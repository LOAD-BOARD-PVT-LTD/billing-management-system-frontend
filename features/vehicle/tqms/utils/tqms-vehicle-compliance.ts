import type {
	TqmsVehicleDetails,
	TqmsVehicleDocument,
} from '@/features/billing/schemas/tqms-vehicle-details.schema';
import {
	bikramSambatToGregorian,
	formatBikramSambatDate,
	parseBikramSambatDate,
} from '@/utils/nepali-calender-dates/nepali-date';
import { toEnglishDigits, toNepaliDigits } from '@/utils/numbers';

export type NormalizedTqmsDocumentType =
	| 'BLUEBOOK'
	| 'INSURANCE_POLICY'
	| 'ROUTE_PERMIT'
	| 'CHECK_PASS';

type CompliancePeriodShape = {
	StartBs?: string | number | null;
	StartAd?: string | number | null;
	ExpiryBs?: string | number | null;
	ExpiryAd?: string | number | null;
	DownloadUrl?: string | null;
	[key: string]: unknown;
};

function asText(value: unknown): string {
	return value !== null && value !== undefined ? String(value).trim() : '';
}

function parseDateParts(
	raw: string | number | null | undefined,
): { year: number; month: number; day: number } | null {
	const text = toEnglishDigits(asText(raw));
	if (!text) return null;

	let year: number;
	let month: number;
	let day: number;

	const yearFirstMatch = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/u.exec(text);
	if (yearFirstMatch) {
		year = Number.parseInt(yearFirstMatch[1] ?? '', 10);
		month = Number.parseInt(yearFirstMatch[2] ?? '', 10);
		day = Number.parseInt(yearFirstMatch[3] ?? '', 10);
	} else {
		const yearLastMatch = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:[T\s].*)?$/u.exec(text);
		if (!yearLastMatch) return null;

		const first = Number.parseInt(yearLastMatch[1] ?? '', 10);
		const second = Number.parseInt(yearLastMatch[2] ?? '', 10);
		year = Number.parseInt(yearLastMatch[3] ?? '', 10);
		if (first > 12 && second >= 1 && second <= 12) {
			month = second;
			day = first;
		} else {
			month = first;
			day = second;
		}
	}

	if (
		!Number.isFinite(year)
		|| !Number.isFinite(month)
		|| !Number.isFinite(day)
		|| month < 1
		|| month > 12
		|| day < 1
		|| day > 32
	) {
		return null;
	}

	return { year, month, day };
}

export function parseTqmsDateToGregorian(raw: string | number | null | undefined): Date | null {
	const parsed = parseDateParts(raw);
	if (!parsed) return null;

	const { year, month, day } = parsed;
	if (year >= 2050) {
		try {
			const normalized = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
			const bsParts = parseBikramSambatDate(normalized);
			return bsParts ? bikramSambatToGregorian(bsParts) : null;
		} catch {
			return null;
		}
	}

	if (year >= 1900 && year < 2050) {
		const adDate = new Date(year, month - 1, day);
		if (
			adDate.getFullYear() !== year
			|| adDate.getMonth() !== month - 1
			|| adDate.getDate() !== day
		) {
			return null;
		}
		return adDate;
	}

	return null;
}

export function toCanonicalBsDate(raw: string | number | null | undefined): string {
	const parsed = parseDateParts(raw);
	if (!parsed) return '';

	const { year, month, day } = parsed;
	if (year >= 2050) {
		const normalized = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
		return parseBikramSambatDate(normalized) ? normalized : '';
	}

	if (year >= 1900 && year < 2050) {
		const adDate = new Date(year, month - 1, day);
		if (
			adDate.getFullYear() !== year
			|| adDate.getMonth() !== month - 1
			|| adDate.getDate() !== day
		) {
			return '';
		}
		try {
			return formatBikramSambatDate(adDate);
		} catch {
			return '';
		}
	}

	return '';
}

export function resolveCanonicalBsDate(
	bs: string | number | null | undefined,
	ad: string | number | null | undefined,
): string {
	return toCanonicalBsDate(bs) || toCanonicalBsDate(ad);
}

export function formatTqmsDateToBs(
	bs: string | number | null | undefined,
	ad: string | number | null | undefined,
	options: {
		separator?: '/' | '-';
		nepaliDigits?: boolean;
		fallback?: string;
	} = {},
): string {
	const { separator = '/', nepaliDigits = true, fallback = '—' } = options;
	const canonical = resolveCanonicalBsDate(bs, ad);
	if (!canonical) return fallback;
	const formatted = separator === '-' ? canonical : canonical.replaceAll('-', separator);
	return nepaliDigits ? toNepaliDigits(formatted) : formatted;
}

export function formatTqmsPeriodToBs(
	startBs: string | number | null | undefined,
	startAd: string | number | null | undefined,
	expiryBs: string | number | null | undefined,
	expiryAd: string | number | null | undefined,
	options: {
		style?: 'slash' | 'range';
		separator?: string;
		dateSeparator?: '/' | '-';
		nepaliDigits?: boolean;
		fallback?: string;
	} = {},
): string {
	const {
		style = 'range',
		separator = ' - ',
		dateSeparator = '/',
		nepaliDigits = true,
		fallback = style === 'slash' ? '-' : '—',
	} = options;

	const start = formatTqmsDateToBs(startBs, startAd, {
		separator: dateSeparator,
		nepaliDigits,
		fallback: '',
	});
	const expiry = formatTqmsDateToBs(expiryBs, expiryAd, {
		separator: dateSeparator,
		nepaliDigits,
		fallback: '',
	});

	if (style === 'slash') {
		return `${start || fallback} / ${expiry || fallback}`;
	}
	if (start && expiry) return `${start}${separator}${expiry}`;
	return start || expiry || fallback;
}

export function normalizeDocumentType(
	type: string | null | undefined,
): NormalizedTqmsDocumentType | '' {
	const key = asText(type).replace(/[\s-]+/gu, '_').toUpperCase();
	if (key === 'BLUEBOOK' || key === 'BLUE_BOOK') return 'BLUEBOOK';
	if (key === 'INSURANCE_POLICY' || key === 'INSURANCE') return 'INSURANCE_POLICY';
	if (key === 'ROUTE_PERMIT' || key === 'ROUTEPERMIT') return 'ROUTE_PERMIT';
	if (key === 'CHECK_PASS' || key === 'CHECKPASS') return 'CHECK_PASS';
	return '';
}

function documentSortKey(doc: TqmsVehicleDocument): string {
	return (
		resolveCanonicalBsDate(doc.Expires?.Bs, doc.Expires?.Ad)
		|| resolveCanonicalBsDate(doc.Issued?.Bs, doc.Issued?.Ad)
	);
}

export function pickLatestDocumentByType(
	documents: readonly TqmsVehicleDocument[],
	targetType: NormalizedTqmsDocumentType,
): TqmsVehicleDocument | undefined {
	let chosen: TqmsVehicleDocument | undefined;
	let chosenKey = '';
	for (const doc of documents) {
		if (normalizeDocumentType(doc.Type) !== targetType) continue;
		const key = documentSortKey(doc);
		if (!chosen || (key && key >= chosenKey) || (!key && !chosenKey)) {
			chosen = doc;
			chosenKey = key || chosenKey;
		}
	}
	return chosen;
}

function readPeriodAliasText(
	period: CompliancePeriodShape | null | undefined,
	keys: readonly string[],
): string {
	if (!period) return '';
	for (const key of keys) {
		const val = asText(period[key]);
		if (val) return val;
	}
	return '';
}

function enrichPeriodWithDocument<T extends CompliancePeriodShape | null | undefined>(
	period: T,
	doc: TqmsVehicleDocument | undefined,
): (CompliancePeriodShape & Partial<NonNullable<T>>) | undefined {
	if (!period && !doc) return undefined;

	const startAd = readPeriodAliasText(period, ['StartAd', 'startAd', 'start_ad', 'IssuedAd', 'issuedAd', 'ValidFromAd', 'DateFromAd'])
		|| asText(doc?.Issued?.Ad)
		|| null;
	const expiryAd = readPeriodAliasText(period, ['ExpiryAd', 'expiryAd', 'expiry_ad', 'ExpiresAd', 'expiresAd', 'ExpiryDate', 'expiryDate', 'ValidUntilAd', 'ValidUntil', 'validUntil', 'DateToAd'])
		|| asText(doc?.Expires?.Ad)
		|| null;
	const rawStartBs = readPeriodAliasText(period, ['StartBs', 'startBs', 'start_bs', 'IssuedBs', 'issuedBs', 'ValidFromBs', 'DateFromBs']);
	const rawExpiryBs = readPeriodAliasText(period, ['ExpiryBs', 'expiryBs', 'expiry_bs', 'ExpiresBs', 'expiresBs', 'ValidUntilBs', 'DateToBs']);
	const startBs = resolveCanonicalBsDate(rawStartBs, startAd)
		|| resolveCanonicalBsDate(doc?.Issued?.Bs, doc?.Issued?.Ad)
		|| null;
	const expiryBs = resolveCanonicalBsDate(rawExpiryBs, expiryAd)
		|| resolveCanonicalBsDate(doc?.Expires?.Bs, doc?.Expires?.Ad)
		|| null;
	const downloadUrl = readPeriodAliasText(period, ['DownloadUrl', 'downloadUrl', 'download_url'])
		|| asText(doc?.DownloadUrl)
		|| null;

	return {
		...(period ?? {}),
		StartBs: startBs,
		StartAd: startAd,
		ExpiryBs: expiryBs,
		ExpiryAd: expiryAd,
		...(downloadUrl ? { DownloadUrl: downloadUrl } : {}),
	} as CompliancePeriodShape & Partial<NonNullable<T>>;
}

export function mergeTqmsVehicleDetailsWithDocuments(
	details: TqmsVehicleDetails,
	documents: readonly TqmsVehicleDocument[],
): TqmsVehicleDetails {
	const sourceDocuments = documents.length > 0
		? documents
		: (Array.isArray(details.Documents) ? details.Documents : []);
	const enrichedDocuments = sourceDocuments.map((doc) => ({
		...doc,
		...(doc.Issued ? {
			Issued: {
				...doc.Issued,
				Bs: resolveCanonicalBsDate(doc.Issued.Bs, doc.Issued.Ad) || null,
			},
		} : {}),
		...(doc.Expires ? {
			Expires: {
				...doc.Expires,
				Bs: resolveCanonicalBsDate(doc.Expires.Bs, doc.Expires.Ad) || null,
			},
		} : {}),
	}));

	const insuranceDoc = pickLatestDocumentByType(enrichedDocuments, 'INSURANCE_POLICY');
	const checkPassDoc = pickLatestDocumentByType(enrichedDocuments, 'CHECK_PASS');
	const routePermitDoc = pickLatestDocumentByType(enrichedDocuments, 'ROUTE_PERMIT');
	const bluebookDoc = pickLatestDocumentByType(enrichedDocuments, 'BLUEBOOK');

	const existingCompliance = (details.Compliance ?? {}) as Record<string, CompliancePeriodShape | null | undefined>;
	const existingInsurance = existingCompliance.Insurance ?? existingCompliance.insurance;
	const existingCheckPass = existingCompliance.CheckPass ?? existingCompliance.checkPass ?? existingCompliance.check_pass;
	const existingRoutePermit = existingCompliance.RoutePermit ?? existingCompliance.routePermit ?? existingCompliance.route_permit;
	const existingBluebook = existingCompliance.Bluebook
		?? existingCompliance.BlueBook
		?? existingCompliance.bluebook
		?? existingCompliance.blueBook
		?? details.Bluebook
		?? details.BlueBook;

	const mergedInsurance = enrichPeriodWithDocument(existingInsurance, insuranceDoc);
	const mergedCheckPass = enrichPeriodWithDocument(existingCheckPass, checkPassDoc);
	const mergedRoutePermit = enrichPeriodWithDocument(existingRoutePermit, routePermitDoc);
	const mergedBluebook = enrichPeriodWithDocument(existingBluebook, bluebookDoc);

	const registered = details.Registration?.Registered;
	const mergedRegistration = details.Registration
		? {
			...details.Registration,
			...(registered ? {
				Registered: {
					...registered,
					Bs: resolveCanonicalBsDate(registered.Bs, registered.Ad) || null,
				},
			} : {}),
		}
		: details.Registration;

	return {
		...details,
		...(mergedRegistration !== undefined ? { Registration: mergedRegistration } : {}),
		Compliance: {
			...existingCompliance,
			...(mergedInsurance !== undefined ? { Insurance: mergedInsurance } : {}),
			...(mergedCheckPass !== undefined ? { CheckPass: mergedCheckPass } : {}),
			...(mergedRoutePermit !== undefined ? { RoutePermit: mergedRoutePermit } : {}),
			...(mergedBluebook !== undefined ? { Bluebook: mergedBluebook } : {}),
		},
		...(mergedBluebook !== undefined ? { Bluebook: mergedBluebook } : {}),
		Documents: enrichedDocuments,
	};
}
