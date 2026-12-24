export interface DataTableColumn {
  key: string;
  label: string;
  sortable?: boolean;
}

export interface DataTableComponentProps {
  columns: DataTableColumn[];
  data: Array<Record<string, unknown>>;
  searchable?: boolean;
  pageSize?: number;
}
