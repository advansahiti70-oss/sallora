import { StaffPage } from '../components/StaffPage'
import { useLanguage } from '../i18n/useLanguage'
import { usePage } from '../usePage'

/** Until the back end has said who is signed in, or what a link opens. */
export function OneMoment({ lost }: { lost: boolean }) {
  const { language, chooseLanguage, t } = useLanguage()
  usePage({ title: 'Sallora', description: t.description, dark: true })
  return (
    <StaffPage language={language} onLanguage={chooseLanguage}>
      <p className="staff__nothing" role="status">
        {lost ? t.tryingAgain : t.oneMoment}
      </p>
    </StaffPage>
  )
}
