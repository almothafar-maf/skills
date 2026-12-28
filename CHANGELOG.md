# Changelog

## [1.3.2](https://github.com/almothafar-maf/skills/compare/v1.3.1...v1.3.2) (2026-12-28)


### Bug Fixes

* catch a bare &lt;code&gt; placeholder that breaks a PR description ([#21](https://github.com/almothafar-maf/skills/issues/21)) ([7d7bf00](https://github.com/almothafar-maf/skills/commit/7d7bf00de64426055499f41ccc27997ad5e50e52))

## [1.3.1](https://github.com/almothafar-maf/skills/compare/v1.3.0...v1.3.1) (2026-12-23)


### Bug Fixes

* put post-findings' untested-code note right under the code ([#18](https://github.com/almothafar-maf/skills/issues/18)) ([62564b3](https://github.com/almothafar-maf/skills/commit/62564b38d0c913d97b8ac702b967cf951016592c))

## [1.3.0](https://github.com/almothafar-maf/skills/compare/v1.2.0...v1.3.0) (2026-12-23)


### Features

* add the prune-branches skill ([#16](https://github.com/almothafar-maf/skills/issues/16)) ([bdcc540](https://github.com/almothafar-maf/skills/commit/bdcc54035c4dde5438b76173bb7e16feba50800e))
* ask what to do with a sync-jira ticket whose PR closed without merging ([adea242](https://github.com/almothafar-maf/skills/commit/adea2425c94ced666bde355d33daf350740ececd))
* carry a merged PR's Jira key into its release notes in sync-jira ([#11](https://github.com/almothafar-maf/skills/issues/11)) ([7dbf4e1](https://github.com/almothafar-maf/skills/commit/7dbf4e14c72aa304e524df5f45f63bf20b7a7588))
* comment plain-English test steps when sync-jira moves to testing ([#14](https://github.com/almothafar-maf/skills/issues/14)) ([73af333](https://github.com/almothafar-maf/skills/commit/73af33390190688280e78b3350187fb9e4142fbf))
* flag a closed, unassigned issue the user's merged PR closed in sync-jira ([adea242](https://github.com/almothafar-maf/skills/commit/adea2425c94ced666bde355d33daf350740ececd))
* let a sync-jira config carry its repository's own rules ([adea242](https://github.com/almothafar-maf/skills/commit/adea2425c94ced666bde355d33daf350740ececd))
* tag what the skills post so a search shows who uses them ([#17](https://github.com/almothafar-maf/skills/issues/17)) ([1a75169](https://github.com/almothafar-maf/skills/commit/1a75169488200eaed431f130befc6599b8b0acd1))


### Bug Fixes

* add code to a post-findings comment only when it shows the fix best ([#13](https://github.com/almothafar-maf/skills/issues/13)) ([941535b](https://github.com/almothafar-maf/skills/commit/941535bdaac238f0729441f9daff5c78abdfaf3f))
* find PRs closed without merging that close a sync-jira ticket's issues ([adea242](https://github.com/almothafar-maf/skills/commit/adea2425c94ced666bde355d33daf350740ececd))

## [1.2.0](https://github.com/almothafar-maf/skills/compare/v1.1.0...v1.2.0) (2026-12-21)


### Features

* benchmark performance changes in pr-evidence and ask for one in post-findings ([#10](https://github.com/almothafar-maf/skills/issues/10)) ([c23c31f](https://github.com/almothafar-maf/skills/commit/c23c31fcd827ae047c4bceac6e6af9287838864c))


### Bug Fixes

* show a changed response as a diff in the pr-evidence example ([#8](https://github.com/almothafar-maf/skills/issues/8)) ([171b738](https://github.com/almothafar-maf/skills/commit/171b73857e5f7a3677e36013cec42518a751db6d))

## [1.1.0](https://github.com/almothafar-maf/skills/compare/v1.0.0...v1.1.0) (2026-12-21)


### Features

* add the post-findings and verify-fixes skills ([#5](https://github.com/almothafar-maf/skills/issues/5)) ([b018062](https://github.com/almothafar-maf/skills/commit/b0180628ea7eb817641a49ef7db3c9cb4a9857e0))
* add the pr-evidence skill ([#4](https://github.com/almothafar-maf/skills/issues/4)) ([a4fe6b4](https://github.com/almothafar-maf/skills/commit/a4fe6b4c88648583a9061a342eacd8112e5c6628))


### Bug Fixes

* count only a ticket's own work as sync-jira evidence ([#2](https://github.com/almothafar-maf/skills/issues/2)) ([74968b5](https://github.com/almothafar-maf/skills/commit/74968b5b94fadefb83aa7eb1e65c59d21da5adb0))

## 1.0.0 (2026-11-26)


### Features

* add the review-ci skill ([124cc37](https://github.com/almothafar-maf/skills/commit/124cc379572997946d82670ac8c6034e630853ad))
* add the sync-jira skill ([75b5b62](https://github.com/almothafar-maf/skills/commit/75b5b62d7b91b7017e87557ccb21cff60ebda62a))
* install every skill as one plugin that updates itself ([09d2e75](https://github.com/almothafar-maf/skills/commit/09d2e755c2893df6810aa9e0c9d05abfa1be1aa8))
* sync assignees and tighten evidence in sync-jira ([8aa87c8](https://github.com/almothafar-maf/skills/commit/8aa87c8b8aca0af6980b441b3ad9ad2312bd1c6e))


### Bug Fixes

* base sync-jira's on-dev and release checks on complete evidence ([da0558b](https://github.com/almothafar-maf/skills/commit/da0558bd5678d200092ed8b09ffed44e55f7617a))
* handle hotfixes, Refs: lines and others' tickets in sync-jira ([95ae871](https://github.com/almothafar-maf/skills/commit/95ae871eb3f2a198a5a292a07fa68e275680199f))
* keep every scanner finding linked on a sync-jira ticket ([7dc2c3e](https://github.com/almothafar-maf/skills/commit/7dc2c3ecdd5bfdbadb690debeea352c202873e2d))
* keep sync-jira's pending plan in sight and tighten three rules ([c7cf9d2](https://github.com/almothafar-maf/skills/commit/c7cf9d2794e134002ad0b18535d85a226cc440f8))
* make review-ci's measuring steps run as documented ([04f5235](https://github.com/almothafar-maf/skills/commit/04f5235841d3ef42c0f0bec0044d21a699dea1d2))
* match sync-jira to the Atlassian MCP server's current tools ([ac7c6f5](https://github.com/almothafar-maf/skills/commit/ac7c6f59200750140747985763a983ac41e897e7))
* point sync-jira at Atlassian MCP v2 and stop on any missing tool ([816efc1](https://github.com/almothafar-maf/skills/commit/816efc12be37c0afcb94e1b71c8c47b62c7752ea))
* record a sync-jira ticket's release only once its work is complete ([b1f8156](https://github.com/almothafar-maf/skills/commit/b1f815624dd86b5be2cb6e809ee04a7cd814f9b4))
* stop sync-jira failing on cut tool names and full lists ([93d5751](https://github.com/almothafar-maf/skills/commit/93d5751bf18eb14379a1dcc33db039d2da2776be))
