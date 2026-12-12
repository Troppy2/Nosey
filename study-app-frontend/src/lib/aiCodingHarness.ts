export const MY_TESTS_FILENAME = "test_mine.py";
export const AI_CODING_RUNNER_FILENAME = "_ai_coding_runner.py";
export const AI_CODING_RUNNER_MODULE = "_ai_coding_runner";

export const STARTER_MY_TESTS = `import unittest


class TestMine(unittest.TestCase):
    def test_example(self):
        self.assertTrue(True)
`;

export function buildUnittestAdapter(testModuleName: string): string {
  return `import importlib
import io
import unittest


class _CollectingResult(unittest.TestResult):
    def __init__(self):
        super().__init__()
        self.rows = []

    def addSuccess(self, test):
        self.rows.append((test.id(), True, ""))

    def addFailure(self, test, err):
        self.rows.append((test.id(), False, self._exc_info_to_string(err, test)))

    def addError(self, test, err):
        self.rows.append((test.id(), False, self._exc_info_to_string(err, test)))


def run_tests():
    mod = importlib.import_module(${JSON.stringify(testModuleName)})
    suite = unittest.defaultTestLoader.loadTestsFromModule(mod)
    result = _CollectingResult()
    suite.run(result)
    return result.rows
`;
}
