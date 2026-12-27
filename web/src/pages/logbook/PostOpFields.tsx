import { ANAESTHESIA_TYPES, type PostOpFormValues } from '../../lib/postOp'
import type { AnaesthesiaTypeValue } from '../../lib/types'

type PostOpFieldsProps = {
  values: PostOpFormValues
  errors?: Record<string, string>
  onChange: (next: PostOpFormValues) => void
}

type LongField = {
  key: keyof Pick<
    PostOpFormValues,
    'operative_findings' | 'steps_performed' | 'procedure_performed' | 'postoperative'
  >
  label: string
  hint: string
  rows: number
}

const LONG_FIELDS: LongField[] = [
  {
    key: 'operative_findings',
    label: 'Operative findings',
    hint: 'What was found intra-operatively.',
    rows: 5,
  },
  {
    key: 'steps_performed',
    label: 'Steps performed',
    hint: 'The surgical steps, one per line if that helps.',
    rows: 6,
  },
  {
    key: 'procedure_performed',
    label: 'Operative procedure',
    hint: 'Full operative note. No length limit.',
    rows: 10,
  },
  {
    key: 'postoperative',
    label: 'Post-operative treatment',
    hint: 'Orders, medication and follow-up after the procedure.',
    rows: 5,
  },
]

/** The post-operative report inputs shared by the create and edit forms. */
export function PostOpFields({ values, errors = {}, onChange }: PostOpFieldsProps) {
  const set = <K extends keyof PostOpFormValues>(key: K, value: PostOpFormValues[K]): void =>
    onChange({ ...values, [key]: value })
  const isOther = values.anaesthesia_type === 'other'

  return (
    <div className="post-op-fields">
      <div className="form-grid">
        <label className="field">
          <span className="field__label">Preoperative indication</span>
          <textarea
            className="field__control field__control--long"
            rows={3}
            value={values.indication_preop}
            onChange={(event) => set('indication_preop', event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field__label">Postoperative indication</span>
          <textarea
            className="field__control field__control--long"
            rows={3}
            value={values.indication_postop}
            onChange={(event) => set('indication_postop', event.target.value)}
          />
        </label>
      </div>

      <div className="form-grid">
        <label className="field">
          <span className="field__label">Anaesthesia type</span>
          <select
            className="field__control"
            name="anaesthesia_type"
            value={values.anaesthesia_type}
            aria-invalid={errors.anaesthesia_type ? true : undefined}
            onChange={(event) => {
              const next = event.target.value as AnaesthesiaTypeValue
              onChange({
                ...values,
                anaesthesia_type: next,
                anaesthesia_type_other: next === 'other' ? values.anaesthesia_type_other : '',
              })
            }}
          >
            <option value="">Not specified</option>
            {ANAESTHESIA_TYPES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
          {errors.anaesthesia_type && (
            <span className="field__error" role="alert">
              {errors.anaesthesia_type}
            </span>
          )}
        </label>
        {isOther && (
          <label className="field">
            <span className="field__label">Describe the anaesthesia *</span>
            <input
              className="field__control"
              name="anaesthesia_type_other"
              required
              aria-required="true"
              aria-invalid={errors.anaesthesia_type_other ? true : undefined}
              value={values.anaesthesia_type_other}
              placeholder="e.g. Hypnosis with local infiltration"
              onChange={(event) => set('anaesthesia_type_other', event.target.value)}
            />
            {errors.anaesthesia_type_other && (
              <span className="field__error" role="alert">
                {errors.anaesthesia_type_other}
              </span>
            )}
          </label>
        )}
      </div>

      {LONG_FIELDS.map((field) => (
        <label key={field.key} className="field">
          <span className="field__label">{field.label}</span>
          <textarea
            className="field__control field__control--long"
            name={field.key}
            rows={field.rows}
            value={values[field.key]}
            aria-invalid={errors[field.key] ? true : undefined}
            onChange={(event) => set(field.key, event.target.value)}
          />
          <span className="field__hint">{field.hint}</span>
          {errors[field.key] && (
            <span className="field__error" role="alert">
              {errors[field.key]}
            </span>
          )}
        </label>
      ))}
    </div>
  )
}
