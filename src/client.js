const core = require('@actions/core');
const http = require('@actions/http-client');
const config = require('./config');

const RETRY_DELAYS_MS = [1000, 2000, 4000];
const RETRYABLE_STATUS_CODES = [429, 502, 503, 504];
const RETRYABLE_ERROR_CODES = ['ECONNREFUSED', 'ECONNRESET', 'EPIPE'];

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

class HttpClient {
  constructor() {
    this.client = new http.HttpClient();
    this.client.requestOptions = {
      headers: { [http.Headers.ContentType]: 'application/json' },
    };
    this.baseUrl = config.baseUrl;
  }

  async post(path, body) {
    const url = `${this.baseUrl}/${path}`;
    const data = JSON.stringify(body);
    const response = await this.postWithRetries(url, data);
    const { statusCode, statusMessage } = response.message;
    const result = await response.readBody();
    if (statusCode !== 200) {
      throw new Error(
        `POST to ${path} failed: [${statusCode}] ${statusMessage} - ${result}`,
      );
    }
    return JSON.parse(result);
  }

  // The retry options of @actions/http-client never apply to a POST, so they are not used here.
  async postWithRetries(url, data, [delay, ...nextDelays] = RETRY_DELAYS_MS) {
    const isLastAttempt = delay === undefined;
    let reason;
    try {
      const response = await this.client.post(url, data);
      const { statusCode, statusMessage } = response.message;
      if (isLastAttempt || !RETRYABLE_STATUS_CODES.includes(statusCode)) {
        return response;
      }
      // Closes the connection. Draining the body would leave it open for the retry to reuse, and
      // it can time out during the wait.
      response.message.destroy();
      reason = `[${statusCode}] ${statusMessage}`;
    } catch (error) {
      if (isLastAttempt || !RETRYABLE_ERROR_CODES.includes(error.code)) {
        throw error;
      }
      reason = error.message || error.code; // No message when all the addresses of a host fail
    }
    core.info(`Request failed: ${reason}. Retrying in ${delay / 1000}s...`);
    await wait(delay);
    return this.postWithRetries(url, data, nextDelays);
  }
}

module.exports = HttpClient;
