export const mriClasses = ['glioma', 'meningioma', 'pituitary_tumour', 'no_tumour']

export function isMRI(item) {
  return item.type === 'mri' || (item.type === 'imaging' &&
    (item.modality === 'mri' || (!item.modality && item.label === 'MRI Analysis')))
}

export function mriSummary(t, classification) {
  if (!mriClasses.includes(classification)) return t('brainMRI.noClassification')
  const label = t(`brainMRI.classes.${classification}`)
  const summary = classification === 'no_tumour' ? label : t('brainMRI.summary', { label })
  return `${summary} ${t('brainMRI.limit')}`
}
