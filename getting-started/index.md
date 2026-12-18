# Install and sign in

## Install Wippy

Install the Wippy CLI on Linux or macOS:

```sh
curl -fsSL https://hub.wippy.ai/install.sh | bash
```

The script installs to `~/.wippy/bin` and adds it to your shell profile. Open a new terminal and run `wippy version`.

On Windows, download the executable from [Wippy releases](https://hub.wippy.ai/releases) and add its directory to `PATH`. The [Wippy installation guide](https://wippy.ai/en/start/installation/) lists platform requirements.

## Start KickSide

Create a directory for the installation and run the published application:

```sh
mkdir kickside
cd kickside
wippy run kickside/kickside -c --profile quickstart
```

Open `http://localhost:8085`. A fresh quickstart installation creates `admin@kickside.local` with password `kickside-admin`. Sign in and change that password in **System → Users**. Bootstrap credentials apply only to the first boot; restarting with different bootstrap values does not reset an existing account.

Keep the installation directory. It contains the resolved module lock, application database, durable SQLite registry history, uploads, and encryption key. PostgreSQL deployments configure the application connection and registry-history DSN separately; see the [application reference](https://github.com/kicksideai/kickside/blob/main/app/README.md#postgres). Restart from that directory:

```sh
wippy run -c --profile quickstart
```

## Set up the workspace

The first screen creates the administrator account. KickSide then opens the workspace with a **Finish setup** checklist. Every item is optional, each opens in place, and the checklist stays open until you choose **Finish setup**:

- **Workspace name** sets the name shown in the header and login screen.
- **Logo and layout** accepts a square image and selects sidebar or top-bar navigation.
- **AI model** configures a model provider and assigns model classes. Agents need a model to respond.
- **Modules** lists what to add. **Connect your AI tool** (the MCP server) is preselected; other cards include **Read and search documents**, **Track team work**, **Automate repeat work**, **Investigate with sources**, **Manage customers and prospects**, **Send email from workflows**, and **Organize and plan a workspace**. Knowledge, Memory, Agents, inbox and automations, and Sign in with Google are always included.
- **External agent** configures access for an external client.

Change these choices later in **System → Models**, **System → Appearance** (name, logo, layout), and **System → Modules**.

Continue with [your first agent](first-agent.md). For external services, see [connect a provider](first-connection.md); for additional features, see [install a module](first-module.md).
