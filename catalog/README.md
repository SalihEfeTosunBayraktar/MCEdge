# Add-on catalog

MCEdge reads `project-addons.json` from this folder on GitHub (`config/project-addon-catalog.json` holds the URL).
Each entry points to an add-on manifest; put the manifests in `addons/` and give their raw GitHub URL and SHA-256
in the entry. Format and checks: `docs/addons.md`, section "Catalog (Q455)".
