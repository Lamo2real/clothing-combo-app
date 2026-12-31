# Wardrobe

Photograph your clothes once. Open the app and today's outfit is already on the mannequin: calculated, modern old money
menswear from what you own. Next for another, Back to return, turn the mannequin to see every side.

| Part | Where | What |
|---|---|---|
| Web app | `web/` | React 19, TypeScript, three.js. Installs on the phone and works offline |
| Outfit engine | `web/src/engine/` | The style rules, run in the browser |
| Mannequin and photo wrapping | `web/src/scene/`, `web/src/bake/` | Garment shapes made in code, textured from your photos |
| API | `api/` | Python 3.13 on Lambda, DynamoDB, S3, Cognito |
| Background removal | `api/cut/` | Lambda container |
| AWS | `infra/` | Terraform, deployed by GitHub Actions through OIDC |

```bash
cd web && npm ci && npm run dev:mock   # the whole app with demo clothes, no AWS
```

Start with [docs/CONTRACTS.md](docs/CONTRACTS.md). Going live: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). The research behind
the style, look, 3D and backend is in [docs/research/](docs/research/).
