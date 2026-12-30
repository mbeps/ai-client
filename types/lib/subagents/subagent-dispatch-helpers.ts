/** Server identity maps for disambiguating same-named MCP tools across servers. */
export interface ToolIdentityMaps {
  toolServerIdMap?: Record<string, string>;
  toolSourceMap?: Record<string, string>;
  toolRawNameMap?: Record<string, string>;
}
