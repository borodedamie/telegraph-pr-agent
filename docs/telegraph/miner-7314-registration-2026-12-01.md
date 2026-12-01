# Miner 7314 registration check, 1 Dec 2026

Unpaid reads before deploying PyPI support (002 T032, research R10).

- `GET https://devnode.telegraphprotocol.com/api/miners`, entry `7314`: `activation_status: active`, `base_url: https://telegraph-pr-miner-n30sk.vercel.app`, `min_price_usdc: 20000` (0.02 USDC), intent `QUESTION_ANSWERING_GENERAL`, epoch 94 rank 13, score 0.1174, 180 requests served.
- Registered YAML (`yaml_url`, commit `497498e`), lines 28–29: `status_path: outcome`, `success_values: [found, not_found, needs_clarification, out_of_scope]`. Unchanged: `temporarily_unavailable` is not billed.
- The registered description still says npm only; it is not changed by this deploy.
