import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Activity, CalendarDays, MapPin, Save, ShieldCheck, User } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import Card from '../components/common/Card'
import Button from '../components/common/Button'
import Input, { Textarea } from '../components/common/Input'
import { PageLoader } from '../components/common/Loading'
import { useLoadingToast, useToast } from '../components/common/Toast'
import { getUserProfile, updateUserProfile } from '../services/api'

const bloodGroups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']
const legacySexLabels = {
  intersex: 'reports.intersex',
  unknown: 'common.unknown',
  prefer_not_to_say: 'reports.preferNotToSay',
}

const initialForm = {
  name: '',
  email: '',
  mobile: '',
  state: '',
  district: '',
  dob: '',
  biologicalSex: '',
  bloodGroup: '',
  heightCm: '',
  weightKg: '',
  existingConditions: '',
  currentMedications: '',
  knownAllergies: '',
  pregnancyStatus: '',
}

function ageFromDob(value, t) {
  if (!value) return ''
  const birth = new Date(`${String(value).slice(0, 10)}T00:00:00`)
  const today = new Date()
  if (!Number.isFinite(birth.getTime()) || birth > today) return ''
  const days = Math.floor((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - birth) / 86400000)
  let years = today.getFullYear() - birth.getFullYear()
  if (today.getMonth() < birth.getMonth() || (today.getMonth() === birth.getMonth() && today.getDate() < birth.getDate())) years -= 1
  if (years >= 2) return t('profile.years', { value: years })
  const months = Math.floor(days / (365.2425 / 12))
  if (months >= 1) return months === 1 ? t('profile.oneMonth') : t('profile.months', { value: months })
  return days === 1 ? t('profile.oneDay') : t('profile.days', { value: days })
}

function SelectField({ id, name, label, value, onChange, children, required = false, helperText }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-semibold text-ink-900">{label}</label>
      <select
        id={id}
        name={name}
        value={value}
        onChange={onChange}
        required={required}
        className="h-11 px-3 rounded-xl border border-surface-300 bg-white text-[14px] text-ink-900 focus:outline-none focus:border-brand-500"
      >
        {children}
      </select>
      {helperText && <p className="text-[11px] text-ink-400">{helperText}</p>}
    </div>
  )
}

export default function Profile() {
  const { t } = useTranslation()
  const [form, setForm] = useState(initialForm)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  useLoadingToast(saving, t('profile.saving'))
  const [profileComplete, setProfileComplete] = useState(false)
  const { toast } = useToast()
  const location = useLocation()
  const navigate = useNavigate()

  useEffect(() => {
    let active = true
    getUserProfile()
      .then((profile) => {
        if (!active) return
        const profileFields = { ...profile }
        delete profileFields.gender
        setForm({
          ...initialForm,
          ...profileFields,
          dob: profile.dob ? String(profile.dob).slice(0, 10) : '',
          heightCm: profile.heightCm ?? '',
          weightKg: profile.weightKg ?? '',
        })
        setProfileComplete(Boolean(profile.profileComplete))
      })
      .catch(() => {
        if (active) toast({ type: 'error', title: t('profile.loadError'), message: t('common.refresh') })
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [toast])

  function updateField(event) {
    const { name, value } = event.target
    setForm((current) => ({
      ...current,
      [name]: value,
      ...(name === 'biologicalSex' && value !== 'female' ? { pregnancyStatus: '' } : {}),
    }))
  }

  async function saveProfile(event) {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    try {
      const updatedProfile = await updateUserProfile(form)
      setProfileComplete(Boolean(updatedProfile.profileComplete))
      toast({ type: 'success', title: t('profile.savedTitle'), message: t('profile.savedMsg') })
      if (location.state?.onboarding && updatedProfile.profileComplete) {
        navigate(location.state.from?.pathname || '/dashboard', { replace: true })
      }
    } catch (error) {
      toast({ type: 'error', title: t('profile.saveFailed'), message: error.message || t('common.tryAgain') })
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <PageLoader text={t('common.loading')} />

  const maxDob = new Date().toISOString().slice(0, 10)
  const calculatedAge = ageFromDob(form.dob, t)
  const legacySex = legacySexLabels[form.biologicalSex]
  const bloodGroupLabel = form.bloodGroup === 'Unknown' ? t('common.unknown') : form.bloodGroup

  return (
    <div className="p-6 lg:p-8 max-w-5xl mx-auto">
      <div className="mb-8 flex items-start gap-3">
        <div className="w-11 h-11 rounded-xl bg-brand-50 border border-brand-100 flex items-center justify-center flex-shrink-0">
          <User size={21} className="text-brand-500" />
        </div>
        <div>
          <h1 className="text-[26px] font-extrabold text-ink-900 leading-tight">{t('profile.title')}</h1>
          <p className="text-[14px] text-ink-500 mt-1">{t('profile.subtitle')}</p>
        </div>
      </div>

      {!profileComplete && (
        <div className="mb-6 rounded-xl border border-warning-border bg-warning-50 p-4 text-[13px] text-warning-700">
          {t('profile.complete')}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-6 items-start">
        <Card variant="ghost" className="text-center">
          <div className="w-20 h-20 rounded-full bg-brand-500 flex items-center justify-center mx-auto">
            <span className="text-2xl font-extrabold text-white">{(form.name || t('common.user')).split(' ').map((word) => word[0]).join('').slice(0, 2).toUpperCase()}</span>
          </div>
          <h2 className="text-[16px] font-bold text-ink-900 mt-4">{form.name || t('profile.yourName')}</h2>
          <p className="text-[12px] text-ink-500 mt-1">{form.email || t('profile.noEmail')}</p>
          <div className="mt-6 pt-5 border-t border-surface-200 text-left flex flex-col gap-3">
            <div className="flex items-center gap-2 text-[12px] text-ink-500">
              <MapPin size={14} className="text-brand-500" />{form.district || t('profile.noDistrict')}, {form.state || t('profile.noState')}
            </div>
            <div className="flex items-center gap-2 text-[12px] text-ink-500">
              <Activity size={14} className="text-brand-500" />{t('profile.bloodGroup')}: {bloodGroupLabel || t('profile.notSet')}
            </div>
            {calculatedAge && (
              <div className="flex items-center gap-2 text-[12px] text-ink-500">
                <CalendarDays size={14} className="text-brand-500" />{t('reports.age')}: {calculatedAge}
              </div>
            )}
          </div>
        </Card>

        <Card variant="bordered">
          <form onSubmit={saveProfile} className="flex flex-col gap-6">
            <div>
              <h2 className="text-[16px] font-bold text-ink-900">{t('profile.personalInfo')}</h2>
              <p className="text-[12px] text-ink-500 mt-1">{t('profile.personalDesc')}</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input id="name" name="name" label={t('profile.fullName')} value={form.name} onChange={updateField} required />
              <Input id="email" name="email" label={t('profile.email')} type="email" value={form.email} onChange={updateField} required readOnly />
              <Input id="mobile" name="mobile" label={t('profile.mobile')} value={form.mobile} onChange={updateField} />
              <div>
                <Input id="dob" name="dob" label={t('profile.dob')} type="date" value={form.dob} onChange={updateField} max={maxDob} required />
                {calculatedAge && <p className="text-[11px] text-ink-400 mt-1.5">{calculatedAge}</p>}
              </div>
            </div>

            <div className="pt-5 border-t border-surface-200">
              <h2 className="text-[16px] font-bold text-ink-900">{t('profile.healthDetails')}</h2>
              <p className="text-[12px] text-ink-500 mt-1 mb-4">{t('profile.healthDesc')}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <SelectField
                  id="biologicalSex"
                  name="biologicalSex"
                  label={t('profile.gender')}
                  value={form.biologicalSex || ''}
                  onChange={updateField}
                  required
                >
                  <option value="" disabled>{t('profile.choose')}</option>
                  {legacySex && <option value={form.biologicalSex} hidden disabled>{t(legacySex)}</option>}
                  <option value="male">{t('reports.male')}</option>
                  <option value="female">{t('reports.female')}</option>
                  <option value="other">{t('profile.other')}</option>
                </SelectField>
                <SelectField id="bloodGroup" name="bloodGroup" label={t('profile.bloodGroup')} value={form.bloodGroup || ''} onChange={updateField}>
                  <option value="">{t('profile.bloodGroupPlaceholder')}</option>
                  {form.bloodGroup && !bloodGroups.includes(form.bloodGroup) && form.bloodGroup !== 'Unknown' && (
                    <option value={form.bloodGroup} hidden disabled>{form.bloodGroup}</option>
                  )}
                  {bloodGroups.map(group => <option key={group} value={group}>{group}</option>)}
                  <option value="Unknown">{t('common.unknown')}</option>
                </SelectField>
                <Input id="heightCm" name="heightCm" label={t('profile.height')} type="number" min="30" max="260" step="0.1" value={form.heightCm} onChange={updateField} />
                <Input id="weightKg" name="weightKg" label={t('profile.weight')} type="number" min="0.3" max="500" step="0.1" value={form.weightKg} onChange={updateField} />
                {form.biologicalSex === 'female' && (
                  <SelectField id="pregnancyStatus" name="pregnancyStatus" label={t('reports.pregnancyLabel')} value={form.pregnancyStatus || ''} onChange={updateField}>
                    <option value="">{t('profile.notSet')}</option>
                    <option value="unknown">{t('common.unknown')}</option>
                    <option value="not_pregnant">{t('reports.notPregnant')}</option>
                    <option value="pregnant">{t('reports.pregnant')}</option>
                    <option value="not_applicable">{t('reports.notApplicable')}</option>
                  </SelectField>
                )}
                <Input id="state" name="state" label={t('profile.state')} value={form.state || ''} onChange={updateField} />
                <Input id="district" name="district" label={t('profile.district')} value={form.district || ''} onChange={updateField} />
                <Textarea id="existingConditions" name="existingConditions" label={t('profile.conditions')} rows={3} value={form.existingConditions || ''} onChange={updateField} />
                <Textarea id="currentMedications" name="currentMedications" label={t('profile.medications')} rows={3} value={form.currentMedications || ''} onChange={updateField} />
                <Textarea id="knownAllergies" name="knownAllergies" label={t('profile.allergies')} rows={3} value={form.knownAllergies || ''} onChange={updateField} />
              </div>
            </div>

            <div className="flex items-start gap-2 p-3 rounded-xl bg-brand-50 border border-brand-100">
              <ShieldCheck size={15} className="text-brand-500 mt-0.5 flex-shrink-0" />
              <p className="text-[11px] text-ink-500 leading-relaxed">
                {t('profile.notice')}
              </p>
            </div>
            <div className="flex justify-end">
              <Button type="submit" loading={saving} leftIcon={<Save size={16} />}>{t('common.saveChanges')}</Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  )
}
