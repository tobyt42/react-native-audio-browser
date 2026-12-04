import { githubApi, recover } from './runner-recovery.ts'

const { GITHUB_REPOSITORY, GH_TOKEN, RECOVERY_RUN_ID } = process.env
if (
  !GITHUB_REPOSITORY ||
  !GH_TOKEN ||
  !RECOVERY_RUN_ID ||
  !/^\d+$/.test(RECOVERY_RUN_ID)
) {
  throw new Error(
    'GITHUB_REPOSITORY, GH_TOKEN and a numeric RECOVERY_RUN_ID are required'
  )
}
await recover(githubApi(GITHUB_REPOSITORY, GH_TOKEN), Number(RECOVERY_RUN_ID))
