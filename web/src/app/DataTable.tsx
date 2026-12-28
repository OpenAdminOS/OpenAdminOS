import type { ReactNode } from "react";

export function DataTable({
  headers,
  rows,
  wide = false,
  render = (text) => text,
}: {
  headers: string[];
  rows: string[][];
  wide?: boolean;
  render?: (text: string) => ReactNode;
}) {
  const sizing = wide
    ? headers.length === 3 ? "w-full min-w-[35rem]" : "w-full min-w-[42rem]"
    : "min-w-full";

  return (
    <div className="overflow-x-auto rounded-[14px] border border-brand-line bg-brand-surface">
      <table className={`${sizing} border-collapse text-left text-sm [overflow-wrap:normal]`}>
        <thead className="bg-brand-raised text-brand-ink">
          <tr>
            {headers.map((header) => (
              <th key={header} scope="col" className={`${wide ? "min-w-32 " : ""}border-b border-brand-line px-4 py-3 font-semibold`}>
                {render(header)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-brand-ink/10">
          {rows.map((row, index) => (
            <tr key={index} className="align-top">
              {row.map((cell, column) => (
                <td key={column} className="px-4 py-3 leading-6 text-brand-muted">
                  {render(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
