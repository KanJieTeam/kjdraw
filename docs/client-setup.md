# Connect one coding agent to a project

Use the installed KJDraw CLI from a trusted project directory. These commands are for this development branch. A released package may predate them. Run `kjdraw --help` to check.

```sh
kjdraw setup
kjdraw setup --client claude --input example.dxf
kjdraw setup --client claude --input example.dxf --apply
```

The first command checks names on PATH without launching other clients. A missing executable can also mean a GUI-only installation. The preview validates the input and reports the selected project files. Only `--apply` writes configuration. It refuses conflicting entries and does not require API keys. Keep absolute machine paths and local project settings out of shared commits.

Use `--workspace <directory>` to select another project. Input paths are relative to it. Without `--input`, the installer creates or reuses `.kjdraw/host.kjd` in millimeters. Review an existing file before using it. MCP proposals go to `.kjdraw/proposals`. Approval remains a separate host action.

| Client ID | Project integration |
| --- | --- |
| `codex` | [Repository Skill](https://developers.openai.com/codex/skills/) in `.agents/skills/kjdraw-cad`. Run the returned `readCommand` argument array with the CLI on PATH. The Skill does not bind a file. |
| `claude` | [Claude Code](https://code.claude.com/docs/en/mcp) project MCP and Skill |
| `codebuddy` | [CodeBuddy Code](https://www.codebuddy.ai/docs/cli/mcp) project MCP |
| `cursor` | [Cursor](https://cursor.com/docs/context/mcp) project MCP and Skill |
| `opencode` | [OpenCode](https://opencode.ai/docs/mcp-servers) local command in `opencode.json` |
| `kimi-code` | MCP with the Kimi tool profile and Skill |
| `traecode` | Project MCP and Skill |
| `zcode` | Native project MCP and Skill |
| `workbuddy` | Project MCP |

Claude Code and CodeBuddy Code share the same `.mcp.json` entry. Use separate project directories to point them at different drawings. Existing JSONC files may require manual merging. Restart your client, inspect its tools and request a read before proposing a change. The CLI verifies local files only. Test the target client and provider separately. The existing `kjdraw onboard` and `kjdraw doctor` commands target the user installation.
