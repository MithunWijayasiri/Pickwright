// Locator-related type definitions

export type LocatorStrategy =
  | 'getByTestId'
  | 'getByRole'
  | 'getByLabel' // never generated; history saved by v1.2.0 and earlier can hold it
  | 'getByPlaceholder'
  | 'getByText'
  | 'getByAltText'
  | 'getByTitle'
  | 'locator'; // CSS fallback

export interface LocatorReason {
  code: string;
  message: string;
}

export interface LocatorCandidate {
  strategy: LocatorStrategy;
  value: string;
  score: number;
  unique: boolean;
  /**
   * A CSS selector equivalent usable with querySelectorAll for uniqueness checks.
   * null for strategies that can't be verified via the DOM (role/text).
   */
  cssEquivalent: string | null;
  reasons?: LocatorReason[];
}

export interface LocatorResult {
  best: LocatorCandidate | undefined;
  alternatives: LocatorCandidate[];
}
