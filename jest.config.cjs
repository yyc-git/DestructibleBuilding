module.exports = {
  testEnvironment: "node",
  // 3 个 headless Chrome/swiftshader 时序探针（sf2-p0/sf3-p0/perf-p0）并发会相互抢占 CPU 导致帧时/过渡墙钟抖动；串行执行保证同机可比
  maxWorkers: 1,
  roots: ["<rootDir>/test"],
  testMatch: ["**/*.test.ts"],
  moduleFileExtensions: ["ts", "js", "json"],
  moduleNameMapper: { "^(\\.{1,2}/.*)\\.js$": "$1" },
  reporters: ["default", "<rootDir>/scripts/reporter.cjs"],
  transform: {
    "^.+\\.ts$": [
      "ts-jest",
      { tsconfig: "<rootDir>/tsconfig.test.json", diagnostics: true },
    ],
  },
};
