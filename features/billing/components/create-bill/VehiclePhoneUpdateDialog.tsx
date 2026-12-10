'use client';

import { useState, type FormEvent } from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { vehiclePhoneUpdateSchema, type VehiclePhoneUpdateInput } from '@/features/billing/schemas/vehicle-phone-update.schema';
import type { BillingVehicle } from '@/features/billing/model/types';
import {
	PHONE_NUMBER_MAX_LENGTH,
	sanitizePhoneNumberInput,
	validatePhoneNumber,
} from '@/lib/validation/phone';

export function VehiclePhoneUpdateDialog({
	vehicle,
	open,
	isSaving,
	onOpenChange,
	onSubmit,
}: {
	vehicle: BillingVehicle;
	open: boolean;
	isSaving: boolean;
	onOpenChange: (open: boolean) => void;
	onSubmit: (input: VehiclePhoneUpdateInput) => Promise<void>;
}) {
	const [phone, setPhone] = useState(vehicle.smsPhone || vehicle.phone);
	const [error, setError] = useState<string | null>(null);
	const phoneInlineError = validatePhoneNumber(phone, { required: false });

	const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const result = vehiclePhoneUpdateSchema.safeParse({ phone });
		if (!result.success) {
			setError(result.error.issues[0]?.message ?? 'कृपया विवरण जाँच गर्नुहोस्।');
			return;
		}

		try {
			setError(null);
			await onSubmit(result.data);
		} catch (submitError) {
			setError(submitError instanceof Error ? submitError.message : 'नम्बर परिवर्तन गर्न सकिएन।');
		}
	};

	return (
		<Dialog open={open} onOpenChange={(nextOpen) => { if (!isSaving) onOpenChange(nextOpen); }}>
			<DialogContent className="max-h-[min(85vh,calc(100dvh-2rem))] overflow-y-auto rounded-2xl sm:max-w-xl">
				<DialogHeader className="text-left">
					<DialogTitle className="text-xl">SMS नम्बर परिवर्तन गर्नुहोस्</DialogTitle>
					<DialogDescription>
						{vehicle.vehicleNumber} का लागि SMS पठाउने नम्बर परिवर्तन गर्नुहोस्। धनीको TQMS फोन नम्बर यथावत् रहनेछ।
					</DialogDescription>
				</DialogHeader>

				<form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
					<label className="block space-y-1.5 text-sm font-medium">
						धनीको हालको नम्बर
						<Input value={vehicle.phone} readOnly className="bg-muted/40" />
						<span className="block text-xs font-normal text-muted-foreground">यो TQMS बाट आएको मुख्य धनीको फोन नम्बर हो र परिवर्तन हुँदैन।</span>
					</label>

					<label className="block space-y-1.5 text-sm font-medium">
						सक्रिय SMS नम्बर
						<Input
							type="tel"
							inputMode="numeric"
							autoComplete="tel"
							maxLength={PHONE_NUMBER_MAX_LENGTH}
							pattern="[0-9]{10}"
							value={phone}
							aria-invalid={Boolean(phoneInlineError || error)}
							onChange={(event) => {
								setPhone(sanitizePhoneNumberInput(event.target.value));
								setError(null);
							}}
							placeholder="9841234567"
							required
						/>
						<span className="block text-xs font-normal text-muted-foreground">यो नम्बर सक्रिय SMS नम्बरका रूपमा VehicleResource को metadata र tags मा सुरक्षित हुनेछ।</span>
						{phoneInlineError ? (
							<p role="alert" className="text-xs font-normal text-destructive">
								{phoneInlineError}
							</p>
						) : null}
					</label>

					{error && (
						<p role="alert" className="rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive">
							{error}
						</p>
					)}

					<div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
						<Button
							type="button"
							variant="outline"
							disabled={isSaving}
							onClick={() => { setPhone(sanitizePhoneNumberInput(vehicle.phone)); setError(null); }}
							leftIcon={<RotateCcw className="h-4 w-4" />}
						>
							हालको नम्बर राख्नुहोस्
						</Button>
						<Button type="submit" loading={isSaving} disabled={isSaving || Boolean(phoneInlineError)}>सेभ गर्नुहोस्</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}
