import { existsSync } from 'node:fs';

process.env.GEMINI_API_KEY = 'synthetic-gemini-integration-key';
globalThis.fetch = async () => {
  throw new Error('Outbound fetch is disabled in integration tests.');
};

if (existsSync('.env')) process.loadEnvFile('.env');
const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
if (!testDatabaseUrl) {
  throw new Error(
    'Thiếu TEST_DATABASE_URL; hãy cấu hình database riêng cho test:int.',
  );
}

process.env.DATABASE_URL = testDatabaseUrl;
process.env.JWT_SECRET = 'cwrm-integration-test-secret-only-never-deploy';
process.env.JWT_EXPIRES_IN_SECONDS = '3600';
process.env.BCRYPT_COST = '4';
