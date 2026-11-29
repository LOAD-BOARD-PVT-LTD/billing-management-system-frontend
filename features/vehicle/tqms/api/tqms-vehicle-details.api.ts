import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import {
	parseTqmsVehicleDetailsResponse,
	parseTqmsVehicleDocumentsResponse,
	type TqmsVehicleDetails,
	type TqmsVehicleDocument,
} from '../../../billing/schemas/tqms-vehicle-details.schema';
import { mergeTqmsVehicleDetailsWithDocuments } from '../utils/tqms-vehicle-compliance';

export async function getTqmsVehicleDocuments(
	vehicleNumber: string,
	signal?: AbortSignal,
): Promise<TqmsVehicleDocument[]> {
	const normalizedVehicleNumber = vehicleNumber.trim();
	if (!normalizedVehicleNumber) {
		return [];
	}

	const payload = await apiClient.get<unknown>(
		endpoints.tqms.vehicleDocuments(normalizedVehicleNumber),
		{ signal },
	);
	return parseTqmsVehicleDocumentsResponse(payload);
}

export async function getTqmsVehicleDetails(
	vehicleNumber: string,
	signal?: AbortSignal,
): Promise<TqmsVehicleDetails> {
	const normalizedVehicleNumber = vehicleNumber.trim();
	if (!normalizedVehicleNumber) {
		throw new Error('Vehicle number is required to load TQMS vehicle details.');
	}

	const [detailsResult, documentsResult] = await Promise.allSettled([
		apiClient.get<unknown>(
			endpoints.tqms.vehicleDetails(normalizedVehicleNumber),
			{ signal },
		),
		getTqmsVehicleDocuments(normalizedVehicleNumber, signal),
	]);

	if (detailsResult.status === 'rejected') {
		throw detailsResult.reason;
	}

	const details = parseTqmsVehicleDetailsResponse(detailsResult.value);
	const documents = documentsResult.status === 'fulfilled' ? documentsResult.value : [];
	return mergeTqmsVehicleDetailsWithDocuments(details, documents);
}
