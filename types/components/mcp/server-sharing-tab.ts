/**
 * Props for ServerSharingTab component.
 *
 * @interface ServerSharingTabProps
 */
export interface ServerSharingTabProps {
  /**
   * Unique identifier of the MCP server.
   * Used to locate the server in state and toggle public sharing.
   */
  serverId: string;
}
