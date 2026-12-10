import { memo, type ReactNode } from 'react';

import { LoadingSpinner } from '@/components/common/LoadingSpinner';
import { EmptyState, type EmptyStateProps } from '@/components/feedback/EmptyState';
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from '@/components/ui/table';
import { cn } from '@/utils/cn';

export interface DataTableColumn<TData> {
	id: string;
	header: ReactNode;
	cell: (row: TData) => ReactNode;
	headerClassName?: string;
	cellClassName?: string;
}

export interface DataTableProps<TData> {
	columns: DataTableColumn<TData>[];
	data: TData[];
	getRowId?: (row: TData, index: number) => string | number;
	getRowClassName?: (row: TData, index: number) => string | undefined;
	onRowMouseEnter?: (row: TData) => void;
	isLoading?: boolean;
	loadingLabel?: string;
	emptyState?: Omit<EmptyStateProps, 'className'>;
	ariaLabel?: string;
	className?: string;
	tableClassName?: string;
	containerClassName?: string;
	stickyHeader?: boolean;
	footer?: ReactNode;
}

interface DataTableRowProps<TData> {
	row: TData;
	columns: DataTableColumn<TData>[];
	rowClassName?: string;
	onRowMouseEnter?: (row: TData) => void;
}

function DataTableRowInner<TData>({ row, columns, rowClassName, onRowMouseEnter }: DataTableRowProps<TData>) {
	return (
		<TableRow
			className={rowClassName}
			onMouseEnter={onRowMouseEnter ? () => onRowMouseEnter(row) : undefined}
		>
			{columns.map((column) => (
				<TableCell key={column.id} className={column.cellClassName}>
					{column.cell(row)}
				</TableCell>
			))}
		</TableRow>
	);
}

const DataTableRow = memo(DataTableRowInner) as typeof DataTableRowInner;

export function DataTable<TData>({
	columns,
	data,
	getRowId,
	getRowClassName,
	onRowMouseEnter,
	isLoading = false,
	loadingLabel = 'Loading data...',
	emptyState,
	ariaLabel = 'Data table',
	className,
	tableClassName,
	containerClassName,
	stickyHeader = false,
	footer,
}: DataTableProps<TData>) {
	return (
		<div className={cn('space-y-3', className)}>
			<Table
				aria-label={ariaLabel}
				className={tableClassName}
				containerClassName={containerClassName}
				stickyHeader={stickyHeader}
			>
				<TableHeader>
					<TableRow>
						{columns.map((column) => (
							<TableHead key={column.id} className={column.headerClassName}>
								{column.header}
							</TableHead>
						))}
					</TableRow>
				</TableHeader>
				<TableBody>
					{isLoading ? (
						<TableRow>
							<TableCell colSpan={columns.length} className="h-40 text-center">
								<div className="flex justify-center">
									<LoadingSpinner label={loadingLabel} />
								</div>
							</TableCell>
						</TableRow>
					) : data.length === 0 ? (
						<TableRow>
							<TableCell colSpan={columns.length} className="p-0">
								<EmptyState
									title={emptyState?.title ?? 'No results found'}
									description={emptyState?.description}
									icon={emptyState?.icon}
									actionLabel={emptyState?.actionLabel}
									onAction={emptyState?.onAction}
									className="min-h-48"
								/>
							</TableCell>
						</TableRow>
					) : (
						data.map((row, index) => (
							<DataTableRow
								key={getRowId?.(row, index) ?? index}
								row={row}
								columns={columns}
								rowClassName={getRowClassName?.(row, index)}
								onRowMouseEnter={onRowMouseEnter}
							/>
						))
					)}
				</TableBody>
				{!isLoading && data.length > 0 ? footer : null}
			</Table>
		</div>
	);
}
