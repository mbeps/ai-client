/** Bounds options for reading or validating a ZIP archive. */
export interface ZipReadOptions {
  maxEntries?: number;
  maxUncompressedBytes?: number;
}

/** Represents a single parsed ZIP archive entry. */
export interface ZipEntry {
  path: string;
  data: Buffer;
  isDirectory: boolean;
}
