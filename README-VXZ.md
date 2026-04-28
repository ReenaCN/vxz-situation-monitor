# VXZ Situation Intelligence — Corresponding Source

This repository contains the corresponding source code for the public `situation.vxz.us` deployment of **VXZ Situation Intelligence**.

It is based on the upstream open-source project **World Monitor** by Elie Habib:

- Upstream repository: <https://github.com/koala73/worldmonitor>
- Upstream copyright: Copyright (C) 2024–2026 Elie Habib
- License: GNU Affero General Public License v3.0

## VXZ modifications

This deployment includes VXZ-specific changes such as:

- private VXZ/Situation Intelligence branding and footer notices;
- public Open Source / Source Code / Disclaimer pages;
- legal and risk-disclaimer wording for AI-assisted situation intelligence;
- UI adjustments used by `situation.vxz.us`;
- deployment/runtime configuration for the self-hosted Docker build.

## License

This modified version is distributed under the GNU Affero General Public License v3.0, consistent with the upstream license. See [`LICENSE`](./LICENSE).

## Security and private operations

This public source tree intentionally excludes secrets and private runtime material, including but not limited to:

- `.env` files;
- API keys, tokens, passwords, private credentials;
- runtime databases, caches, logs, and generated data;
- infrastructure-only private deployment files.

To run your own instance, copy the example/self-hosting configuration and provide your own API keys where needed.

## Disclaimer

VXZ Situation Intelligence is for informational, research, and situational-awareness purposes only. It does not provide investment, legal, security, military, medical, political, emergency-response, or other professional advice. Users should independently verify all information and make their own decisions.
