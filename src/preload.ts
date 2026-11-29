// Preloading of the images of the pages around the one shown in the reader
// (src/components/IssueViewer.svelte), so that changing page is instant.

// Subset of the Network Information API (navigator.connection), which only
// some browsers have
export interface ConnectionInfo {
  saveData?: boolean;
  effectiveType?: string;
}

// Whether preloading is welcome on this connection: not when the person
// asked to save data, nor on very slow connections, where it would compete
// with the image being read. Unknown connections preload.
export function canPreload(connection: ConnectionInfo | undefined) {
  if (!connection) return true;
  if (connection.saveData) return false;
  return !["slow-2g", "2g"].includes(connection.effectiveType ?? "");
}

// Pages whose image to preload while `page` is shown, most useful first: the
// next one (reading forward), then the previous one. 1-based, within the
// issue.
export function pagesToPreload(page: number, pageCount: number) {
  return [page + 1, page - 1].filter((p) => p >= 1 && p <= pageCount);
}
