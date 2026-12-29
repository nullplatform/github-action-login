const process = require('process');
const cp = require('child_process');
const path = require('path');
const dotenv = require('dotenv');

dotenv.config();

test('test runs correctly for valid access token', () => {
  const ip = path.join(__dirname, 'index.js');
  // With no GITHUB_ENV file to write to, the action prints the variable
  const env = { ...process.env, GITHUB_ENV: '' };
  const result = cp.execSync(`node ${ip}`, { env }).toString();
  // A failed toContain would print the output, which holds the access token
  expect(result.includes('NULLPLATFORM_ACCESS_TOKEN')).toBe(true);
});

test('test fails for invalid access token', () => {
  process.env['INPUT_API-KEY'] = '123456';
  const ip = path.join(__dirname, 'index.js');
  expect(() => cp.execSync(`node ${ip}`, { env: process.env })).toThrowError(
    /Command failed/,
  );
});

test('test fails for missing api key', () => {
  process.env['INPUT_API-KEY'] = undefined;
  const ip = path.join(__dirname, 'index.js');
  expect(() => cp.execSync(`node ${ip}`, { env: process.env })).toThrowError(
    /Command failed/,
  );
});
