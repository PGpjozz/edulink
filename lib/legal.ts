/**
 * Who runs BrightCampus, as the terms of use must state (section 43 of the
 * Electronic Communications and Transactions Act).
 *
 * The terms page and every link to it stay hidden until all of these are filled in.
 */
export type LegalDetails = {
    /**
     * Full legal name of the business. The owner gave "Pjozz Technologies" on 30 December 2026, before
     * registering it: check it against the registration. A sole proprietor adds their own full name.
     */
    legalName: string;
    /** For example "private company" or "sole proprietor". */
    businessType: string;
    /** Registration number, or "not applicable" for a sole proprietor. */
    registrationNumber: string;
    placeOfRegistration: string;
    /** Names of the directors or owners. */
    directors: string;
    /** Physical address, also for legal documents. */
    address: string;
    phone: string;
    supportEmail: string;
    /** null until known: decides the VAT sentence next to the prices. */
    vatRegistered: boolean | null;
    /** Date the terms start to apply, for example "5 January 2027". */
    effectiveDate: string;
};

export const LEGAL: LegalDetails = {
    legalName: 'Pjozz Technologies',
    businessType: '',
    registrationNumber: '',
    placeOfRegistration: '',
    directors: '',
    address: '',
    phone: '',
    supportEmail: '',
    vatRegistered: null,
    effectiveDate: '',
};

export function isLegalComplete(details: LegalDetails): boolean {
    return Object.values(details).every((v) => (typeof v === 'string' ? v.trim() !== '' : v !== null));
}

/** True once the terms of use can be shown. */
export const TERMS_PUBLISHED = isLegalComplete(LEGAL);
