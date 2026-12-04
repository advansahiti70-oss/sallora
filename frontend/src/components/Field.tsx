import { useId, useState, type ComponentProps } from 'react'
import type { Messages } from '../i18n/messages'
import './Field.css'

type FieldProps = ComponentProps<'input'> & { label: string; hint?: string }

/** Something to fill in, with its name above it. */
export function Field({ label, hint, children, ...input }: FieldProps) {
  const id = useId()
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <div className="field__box">
        <input {...input} id={id} className="field__input" aria-describedby={hint && `${id}-hint`} />
        {children}
      </div>
      {hint && (
        <p id={`${id}-hint`} className="field__hint">
          {hint}
        </p>
      )}
    </div>
  )
}

/** Where people write an email address or phone number. It takes both, so the keyboard needs letters and digits. */
export function ContactField(props: FieldProps) {
  return <Field name="contact" type="text" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} {...props} />
}

/** A password, with a button to look at it: behind the bar and on a small phone, a typo happens quickly. */
export function PasswordField({ t, ...props }: FieldProps & { t: Messages }) {
  const [shown, setShown] = useState(false)
  return (
    <Field name="password" type={shown ? 'text' : 'password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} {...props}>
      <button type="button" className="field__show" onClick={() => setShown(!shown)}>
        {shown ? t.hide : t.show}
      </button>
    </Field>
  )
}
