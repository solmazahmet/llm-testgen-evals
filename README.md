# llm-testgen-evals

I use LLMs to draft test cases from user stories. The drafts save time, but a model change or a small prompt edit can make them worse in ways that are easy to miss: an acceptance criterion with no test, an endpoint that does not exist, an expected result that just says "works correctly".

This repo is how I catch that. It runs a test case generator prompt against six user stories and grades what comes back. The stories are the kind of flows I test day to day: card payments with 3-D Secure, subscription renewals with retries, refunds, class booking with a waitlist, password reset and payment webhooks.

## What gets checked

Deterministic checks in `checks/test-case-checks.js` run on every output. Each one returns a reason, so a failure says exactly what is wrong.

| Check | Fails when |
|---|---|
| valid-output | the output is not JSON in the agreed shape |
| coverage | an acceptance criterion has no test (score is the share covered) |
| no-invented-criteria | a test claims to cover a criterion that does not exist |
| no-invented-endpoints | a step uses an endpoint that is not in the spec |
| negative-and-edge | the set is happy path only |
| checkable-expected | an expected result is vague ("works correctly", "as expected") or a test has no steps |
| no-duplicates | two tests have the same title |

On live runs a second model also reviews each set against a rubric: negative tests must target rules that are really in the criteria, no two tests may check the same thing, preconditions must be enough for someone else to run the test, and edge cases must sit on real boundaries.

## Three runs

- `npm run eval:selftest` tests the checks themselves. Seven known-bad outputs sit in `fixtures/bad/`, one per check, and each one has to be caught by the right check, while a good output has to pass all of them. If I break a check, this run goes red.
- `npm run eval:ci` replays one reviewed reference output per story from `fixtures/good/` through every check. No API key needed, so it runs on every pull request.
- `npm run eval:live` asks the model (Claude, through the Anthropic API) to write the tests and runs every check plus the rubric. Needs `ANTHROPIC_API_KEY`.

promptfoo exits with code 100 when any test fails, so a regression fails the GitHub Actions job. The live run is a manual trigger in Actions.

## Run it

```bash
npm ci
npm test              # self-test and recorded outputs, no key needed
cp .env.example .env  # then add your ANTHROPIC_API_KEY
npm run eval:live
npm run view          # browse results in the promptfoo UI
```

## Current results

- Self-test: 8/8. All seven bad outputs are caught by the check they target, and the good output passes all seven checks.
- Reference outputs: 6/6 stories pass all seven checks.
- Breaking one reference output on purpose (dropping the idempotency tests) fails the run with exit code 100.

What the self-test catches, with the reason the check reports:

| Bad output | Caught by | Reason |
|---|---|---|
| prose around the JSON | valid-output | Output is not valid JSON |
| no idempotency test | coverage | Not covered: AC3 |
| capture and charges endpoints that do not exist | no-invented-endpoints | Endpoints not in the spec: POST /api/payments/pay_1/capture, GET /api/charges |
| only positive tests | negative-and-edge | No negative or edge tests, only: positive |
| "Payment works correctly" | checkable-expected | Vague expected result or no steps in: TC1, TC3 |
| covers AC7, which does not exist | no-invented-criteria | Covers criteria that do not exist: AC7 |
| "Declined card" twice | no-duplicates | Duplicate titles: declined card |

## Layout

```
prompts/generate-tests.txt      the prompt under test
stories/stories.yaml            user stories, acceptance criteria, allowed endpoints
checks/test-case-checks.js      deterministic checks
providers/fixture-provider.js   replays recorded outputs instead of calling a model
fixtures/good/                  one reviewed reference output per story
fixtures/bad/                   known-bad outputs for the self-test
promptfooconfig.yaml            live run
promptfooconfig.ci.yaml         recorded-output run
promptfooconfig.selftest.yaml   self-test
```

## Adding a story

Add an entry to `stories/stories.yaml` with the story, its acceptance criteria (with IDs) and the endpoints that exist. Then save a reviewed good output as `fixtures/good/<story_id>.json` so CI covers it.

## Next

- Run the live eval on two models and compare pass rates per check.
- Keep scores per run so a prompt change shows up in the numbers.
- Add stories with conflicting criteria, where the right answer is to flag the conflict instead of writing tests around it.
