module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testMatch: ['**/__tests__/**/*.int.spec.ts'],
  moduleFileExtensions: ['ts', 'js', 'json'],
  moduleNameMapper: {
    '^@/(.*)\\.js$': '<rootDir>/src/$1',
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@parkshare/common$': '<rootDir>/../../packages/common/src/index',
    '^@parkshare/common/(.*)\\.js$': '<rootDir>/../../packages/common/src/$1',
    '^@parkshare/common/(.*)$': '<rootDir>/../../packages/common/src/$1',
    '^@parkshare/contracts$': '<rootDir>/../../packages/contracts/src/index',
    '^@parkshare/contracts/(.*)\\.js$': '<rootDir>/../../packages/contracts/src/$1',
    '^@parkshare/contracts/(.*)$': '<rootDir>/../../packages/contracts/src/$1',
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  setupFilesAfterEnv: ['<rootDir>/jest.int.setup.cjs'],
  testTimeout: 30000,
  verbose: true,
  maxWorkers: 1,
  transform: {
    '^.+\\.tsx?$': ['ts-jest', {
      tsconfig: 'tsconfig.test.json',
      isolatedModules: true,
      diagnostics: {
        ignoreCodes: [151002],
      },
    }],
  },
};