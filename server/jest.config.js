export default {
  testEnvironment: "node",
  roots: ["<rootDir>/tests"],
  testMatch: ["**/*.test.js"],
  testTimeout: 30000,
  transform: {
    "^.+\\.js$": ["babel-jest", { configFile: "./babel.config.cjs" }],
  },
  transformIgnorePatterns: ["node_modules/(?!(mongodb-memory-server|mongodb|lib)/)"],
};
