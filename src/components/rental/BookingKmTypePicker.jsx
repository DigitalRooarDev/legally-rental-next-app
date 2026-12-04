'use client';

import { useId } from 'react';

/**
 * A vehicle's km allowance — "Per Day Price (200 km)", "(500 km)",
 * "(Unlimited)" — each with its own daily price.
 *
 * One bordered block with a row per option, the same shape as the date block
 * above it: label and minimum period on the left, price on the right. Real
 * radio inputs inside labels, so the whole row is the hit area and the arrow
 * keys move between options.
 *
 * @param {object} props
 * @param {Array<{value: string, label: string, price: string, minPeriod: string}>} props.options
 * @param {string} props.value
 * @param {(value: string) => void} props.onChange
 * @param {boolean} [props.disabled]  While the listing is being repriced.
 * @param {string} [props.title]
 * @param {boolean} [props.hideTitle]  Inside a dialog that already has a heading:
 *   the legend stays for screen readers but is not shown.
 * @param {boolean} [props.bordered=true]  The outer border round the options.
 * @param {string} [props.note]  Small text after the title in brackets — the
 *   listing's `rental_notes`, e.g. "(Fuel Not Included)".
 */
export default function BookingKmTypePicker({
  options,
  value,
  onChange,
  disabled = false,
  title = 'Choose your KM Plan',
  hideTitle = false,
  bordered = true,
  note = '',
}) {
  const name = useId();

  if (!options?.length) return null;

  return (
    <fieldset className="booking-km-types" disabled={disabled} aria-busy={disabled}>
      <legend className={hideTitle ? 'visually-hidden' : 'booking-km-types-title'}>
        {title}
        {note ? <small className="booking-km-types-note"> ({note})</small> : null}
      </legend>

      <div className={`booking-km-types-list ${bordered ? '' : 'is-plain'}`.trim()}>
        {options.map((option) => {
          const checked = option.value === value;

          return (
            <label key={option.value} className={`booking-km-type ${checked ? 'is-checked' : ''}`}>
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={checked}
                onChange={() => onChange(option.value)}
              />
              <span className="booking-km-type-radio" aria-hidden="true" />
              <span className="booking-km-type-body">
                <span className="booking-km-type-label">{option.label}</span>
                {option.minPeriod ? (
                  <span className="booking-km-type-min">{option.minPeriod}</span>
                ) : null}
              </span>
              {option.price ? <strong className="booking-km-type-price">{option.price}</strong> : null}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
