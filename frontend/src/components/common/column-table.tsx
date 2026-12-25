import type { ComponentProps, ReactNode } from 'react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

/** One column: its heading and cells together; `id` is its name for a page design. */
export type TableColumn<T> = {
  id: string
  head: ReactNode
  cell: (row: T) => ReactNode
  headProps?: ComponentProps<'th'>
  cellProps?: ComponentProps<'td'>
}

/** A list table drawn from a column list (U1): a bordered box that scrolls sideways, a heading row and one row per item. */
export function ColumnTable<T extends { id: string }>({ columns, rows }: { columns: readonly TableColumn<T>[]; rows: readonly T[] }) {
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            {columns.map((column) => (
              <TableHead key={column.id} column={column.id} {...column.headProps}>
                {column.head}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              {columns.map((column) => (
                <TableCell key={column.id} column={column.id} {...column.cellProps}>
                  {column.cell(row)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
