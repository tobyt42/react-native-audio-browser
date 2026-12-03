import { githubApi, waitForTest } from './runner-recovery.ts'

const { GITHUB_REPOSITORY, GH_TOKEN, GITHUB_SHA } = process.env
if (!GITHUB_REPOSITORY || !GH_TOKEN || !GITHUB_SHA) {
  throw new Error('GITHUB_REPOSITORY, GH_TOKEN and GITHUB_SHA are required')
}
await waitForTest(githubApi(GITHUB_REPOSITORY, GH_TOKEN), GITHUB_SHA)
