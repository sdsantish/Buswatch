# @buswatch/mfe-container-apps

Azure Container Apps on the local Docker engine. Port 5190, route `/container-apps`, shortcut `Alt+0`.

- **Left column**:
  - Environment selector (All Environments or one). **+** creates an environment and its Docker network.
  - The app list with a live status (Running, Degraded, Scaled to 0, Provisioning, Failed), the active revision and the running/desired replica count.
- **Center column**:
  - Header: the ingress URL (external) or the internal URL, plus KPIs from `docker stats` (active revision, replicas, CPU %, memory) and the requests served by the ingress.
  - Actions: **Restart**, **Scale to 0** and **Delete**.
  - **Revision management** tab: every revision with its image, status, age and replicas. **Activate** rolls back to that revision; **Edit as new** loads its configuration into the workbench.
  - **Scale & containers** tab: replica slider and number field (0 to `maxReplicas`), and each container's ID, IP, state, uptime, CPU and memory.
- **Right column**:
  - **Configuration & deploy**:
    - Source:
      - **Local project**: paste the repository folder and Buswatch detects how to build it (your Dockerfile, or Quarkus/JAR in JVM mode generated outside the repo), the pre-build (`mvnw package`), a suitable JDK, the env file (`pipelines/config/dev.env`) and the port.
      - A Docker image (with suggestions from local images).
      - A Dockerfile and context.
    - **Rebuild & deploy** in the header compiles the project again and creates a new revision with the same configuration.
    - Ingress: enabled, external or internal, target port, exposed host port.
    - Env vars: literal values or Key Vault secrets. **Paste .env** adds them in bulk.
    - Memory and CPU limits.
    - Deploy progress (pull, build, start) streams live.
  - **Live console**: `docker logs --follow` of the chosen replica, with a text filter, ERROR and WARN quick filters, pause, copy and clear.
- The definitions are mirrored to `buswatch.container-apps.state`. Importing a workspace recreates the environments and apps and deploys each active revision on this machine.
- Deep link: `/container-apps?env=<env>&app=<name>&tab=revisions|scale&panel=deploy|logs&replica=<name>`, or `?new=1` to create an app.
