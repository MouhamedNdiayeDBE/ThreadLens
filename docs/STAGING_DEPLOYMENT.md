# ThreadLens — staging deployment credentials

The staging workflow `.github/workflows/deploy-threadlens.yml` requires two
separate Cloudflare credentials:

- `CLOUDFLARE_API_TOKEN`: Worker and static asset publication only.
- `CLOUDFLARE_D1_STAGING_API_TOKEN`: D1 Read + D1 Write, scoped to the ThreadLens
  staging database `threadlens-staging`.

The Worker token must not be reused for database migrations. The job fails
before publication when the D1 token is absent or lacks permission. It lists
and applies D1 migrations before deploying the staging Worker, then requires
`/readyz` to report schema 6.

Create `CLOUDFLARE_D1_STAGING_API_TOKEN` as a GitHub Actions secret on the
ThreadLens repository. Never place its value in source control or CI logs.
