import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { english, vietnamese } from './translations'

type Language = 'vi' | 'en'
const preferenceKey = 'hust-food-map-language'

const LanguageContext = createContext<{
  language: Language
  setLanguage: (language: Language) => void
  t: typeof vietnamese
} | null>(null)

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>(() => {
    try {
      return localStorage.getItem(preferenceKey) === 'en' ? 'en' : 'vi'
    } catch {
      return 'vi'
    }
  })

  useEffect(() => {
    document.documentElement.lang = language
    document.title = language === 'vi'
      ? 'Bách khoa Food Map — Tìm quán & Dự báo'
      : 'Bách khoa Food Map — Find food & compare wait times'
    try {
      localStorage.setItem(preferenceKey, language)
    } catch {
      // The selected language still works in this tab without browser storage.
    }
  }, [language])

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t: language === 'en' ? english : vietnamese }}>
      {children}
    </LanguageContext.Provider>
  )
}

export function useI18n() {
  const context = useContext(LanguageContext)
  if (!context) throw new Error('Missing language provider')
  return context
}
