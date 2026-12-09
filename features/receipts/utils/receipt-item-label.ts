import { formatDocumentCount } from '@/shared/document-generation/utils/format-currency';

export function formatReceiptItemLabel(item: {
	title: string;
	billingMonths?: number;
	validity?: string;
	note?: string;
}): string {
	const withMonths = Number.isInteger(item.billingMonths) && item.billingMonths && item.billingMonths >= 1
		? `${item.title} (${formatDocumentCount(item.billingMonths)} महिना)`
		: item.title;
	const base = item.validity === 'END_OF_FISCAL_YEAR'
		? `${withMonths} (आर्थिक वर्ष अन्त्य)`
		: withMonths;
	const trimmedNote = item.note?.trim();
	return trimmedNote ? `${base} — ${trimmedNote}` : base;
}
