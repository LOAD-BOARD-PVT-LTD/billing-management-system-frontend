import { z } from 'zod';
import { INVALID_PHONE_NUMBER_ERROR, isValidPhoneNumber } from '@/lib/validation/phone';

export const vehiclePhoneUpdateSchema = z.object({
	phone: z.string()
		.trim()
		.min(1, 'सक्रिय SMS नम्बर आवश्यक छ।')
		.max(32, 'फोन नम्बर धेरै लामो भयो।')
		.refine((value) => isValidPhoneNumber(value), INVALID_PHONE_NUMBER_ERROR),
});

export type VehiclePhoneUpdateInput = z.infer<typeof vehiclePhoneUpdateSchema>;
