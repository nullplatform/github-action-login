const core = require('@actions/core');
const http = require('@actions/http-client');
const HttpClient = require('./client');

const respondWith = (statusCode, body = '{}') => ({
  message: { statusCode, statusMessage: 'mock status', destroy: jest.fn() },
  readBody: async () => body,
});

const TOKEN = { access_token: 'mock_token' };
const succeed = () => respondWith(200, JSON.stringify(TOKEN));

const failWith = (code) => Object.assign(new Error(`mock ${code}`), { code });

describe('http client retries', () => {
  let post;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(core, 'info').mockImplementation(() => {});
    post = jest.spyOn(http.HttpClient.prototype, 'post');
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it.each([429, 502, 503, 504])('retries a %i and returns the next successful response', async (statusCode) => {
    const failure = respondWith(statusCode);
    post.mockResolvedValueOnce(failure)
      .mockResolvedValueOnce(succeed());

    const result = new HttpClient().post('login', { api_key: 'mock_api_key' });
    await jest.runAllTimersAsync();

    await expect(result).resolves.toEqual(TOKEN);
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1]).toEqual(post.mock.calls[0]);
    expect(failure.message.destroy).toHaveBeenCalled();
    expect(core.info).toHaveBeenCalledWith(`Request failed: [${statusCode}] mock status. Retrying in 1s...`);
  });

  it.each(['ECONNREFUSED', 'ECONNRESET', 'EPIPE'])('retries a connection that fails with %s', async (code) => {
    post.mockRejectedValueOnce(failWith(code))
      .mockResolvedValueOnce(succeed());

    const result = new HttpClient().post('login', {});
    await jest.runAllTimersAsync();

    await expect(result).resolves.toEqual(TOKEN);
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('logs the error code when the connection error has no message', async () => {
    post.mockRejectedValueOnce(Object.assign(new Error(), { code: 'ECONNREFUSED' }))
      .mockResolvedValueOnce(succeed());

    const result = new HttpClient().post('login', {});
    await jest.runAllTimersAsync();

    await result;
    expect(core.info).toHaveBeenCalledWith('Request failed: ECONNREFUSED. Retrying in 1s...');
  });

  it('waits 1, 2 and 4 seconds, then fails with the last response', async () => {
    const calledAt = [];
    post.mockImplementation(async () => {
      calledAt.push(Date.now());
      return respondWith(503, 'mock body');
    });

    const result = expect(new HttpClient().post('login', {}))
      .rejects.toThrow('POST to login failed: [503] mock status - mock body');
    await jest.runAllTimersAsync();

    await result;
    expect(calledAt.map((time) => time - calledAt[0])).toEqual([0, 1000, 3000, 7000]);
  });

  it('fails with the connection error when the retries run out', async () => {
    post.mockImplementation(async () => { throw failWith('ECONNRESET'); });

    const result = expect(new HttpClient().post('login', {})).rejects.toThrow('mock ECONNRESET');
    await jest.runAllTimersAsync();

    await result;
    expect(post).toHaveBeenCalledTimes(4);
  });

  it.each([400, 401, 403, 404, 500])('does not retry a %i', async (statusCode) => {
    post.mockResolvedValue(respondWith(statusCode));

    await expect(new HttpClient().post('login', {})).rejects.toThrow(`[${statusCode}]`);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('does not retry any other error', async () => {
    post.mockRejectedValue(new Error('Request timeout: /login'));

    await expect(new HttpClient().post('login', {})).rejects.toThrow('Request timeout: /login');
    expect(post).toHaveBeenCalledTimes(1);
  });
});
