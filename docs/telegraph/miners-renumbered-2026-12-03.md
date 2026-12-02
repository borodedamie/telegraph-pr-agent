# Miner renumbering, snapshot of 2026-12-02T16:40:27Z

Unpaid reads of the live node, saved as [miners-renumbered-2026-12-03.json](miners-renumbered-2026-12-03.json):
`GET /api/miners` and `GET /api/miners?intent=QUESTION_ANSWERING_GENERAL&status=active&limit=100` on `https://devnode.telegraphprotocol.com`.

- **Our miner is id 5083.** The entry with slug `package-release-intel` ("Package Release Intelligence") has `base_url` `https://telegraph-pr-miner-n30sk.vercel.app`, `activation_status: active` and `wallet_address` `0x74f2840c8a564f791f50ad76c38ef078258588dc`, the team's disclosed payout wallet. It is in the active `QUESTION_ANSWERING_GENERAL` list (17 miners).
- **7314 no longer exists.** The node lists 2,252 miners with ids from 58 to 6319; none has id 7314.
- **When:** between 1 Dec 2026, when [miner-7314-registration-2026-12-01.md](miner-7314-registration-2026-12-01.md) read entry 7314 as active and purchases from `buy-pypi.mts` reached it, and 2 Dec 2026 14:51 UTC, when a fixture run found no 7314 and paid fallback miner 5028. No announcement of the change was found.
- The node reports `registered_at: 2026-11-17T07:25:16Z` for 5083, not the original 6 Nov registration, which suggests the miners were re-registered or re-imported with new ids.
- Response: from `v1.4.0` (#88) the Action finds our miner by slug and URL on each run and treats `7314` in workflow files as "our miner".
