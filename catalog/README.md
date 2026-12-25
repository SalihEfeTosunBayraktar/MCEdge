# Add-on catalog

MCEdge reads `project-addons.json` from this folder on GitHub (`config/project-addon-catalog.json` holds the URL).
Each entry points to an add-on manifest; put the manifests in `addons/` and give their raw GitHub URL and SHA-256
in the entry. Format and checks: `docs/addons.md`, section "Catalog (Q455)".

## An entry

| Field | Needed | Meaning |
| --- | --- | --- |
| `id` | yes | snake_case, the same as in the manifest |
| `name`, `author`, `description` | yes | Shown in the list and on the page. `author` is you |
| `version` | yes | x.y.z, the same as in the manifest |
| `features` | yes | What it brings, one short line each (may be empty) |
| `engines` | yes | Engine ids it supports, for example `neoforge-26.3` |
| `url`, `sha256` | yes | The manifest's https address and the SHA-256 of that file |
| `mcedge` | no | Oldest MCEdge it works with, `>=x.y.z` |
| `tr` | no | Turkish `name`, `description` and `features` |
| `logo` | no | `{ "url": ..., "sha256": ... }`, see below |
| `homepage` | no | https address |
| `license` | no | SPDX identifier, for example `MIT` |
| `updated` | no | Date of this version, YYYY-MM-DD |
| `size` | no | Bytes of the file at `url` |

## Logo

- A still PNG, square, 32 to 512 pixels (128 is a good size), at most 256 KB. SVG, GIF, JPEG, WebP and animated PNG are refused.
- https only, with the SHA-256 of the file. A changed logo needs a new checksum in the entry.
- Put it in `addons/` next to the manifest.
- Use art you made or may distribute. Do not use the marks of Mojang, a mod loader or another mod without their permission.
- Without a usable logo MCEdge shows a neutral placeholder.
