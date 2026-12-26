/** Column definition for a generative UI data table. */
export interface DataTableColumn {
  key: string;
  label: string;
  sortable?: boolean;
}

/** Props for the generative UI data table component. */
export interface DataTableComponentProps {
  columns: DataTableColumn[];
  data: Array<Record<string, unknown>>;
  searchable?: boolean;
  pageSize?: number;
}
