# Install and sign in

## Install and start KickSide

On macOS and Linux, run this in a terminal:

```sh
curl -fsSL https://raw.githubusercontent.com/kicksideai/kickside/main/install.sh | bash
```

On Windows, run this in PowerShell:

```powershell
irm https://raw.githubusercontent.com/kicksideai/kickside/main/install.ps1 | iex
```

The command installs the Wippy runtime when it is missing, creates a `kickside` directory with an encryption key, and starts KickSide there. When the output says `KickSide is ready`, open `http://localhost:8085`. KickSide has no default login: the first screen creates your administrator account, and everything after it is the optional **Finish setup** checklist below.

KickSide runs while the terminal stays open. To start it again, run the same command from the same place; it finds the `kickside` directory and keeps your data.

Keep that directory. It contains the resolved module lock, application database, durable SQLite registry history, uploads, and encryption key. PostgreSQL deployments configure the application connection and registry-history DSN separately; see the [application reference](https://github.com/kicksideai/kickside/blob/main/app/README.md#postgres).

### Install step by step

To run the steps yourself, install the [Wippy CLI](https://wippy.ai/en/start/installation/), open a new terminal, and start KickSide in an empty directory:

```sh
mkdir kickside
cd kickside
wippy run kickside/kickside -c --profile quickstart
```

Start it again from that directory:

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
