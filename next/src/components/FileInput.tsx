import type { Ref } from 'react'

// A hidden picture picker. The value is cleared first, so the same picture can be picked again.
export const FileInput = ({ ref, camera, onFiles }: { ref: Ref<HTMLInputElement>; camera?: boolean; onFiles: (files: File[]) => void }) => (
  <input
    ref={ref}
    type="file"
    accept="image/*"
    multiple={!camera}
    capture={camera ? 'environment' : undefined}
    hidden
    onChange={(e) => {
      const files = [...(e.target.files ?? [])]
      e.target.value = ''
      if (files.length) onFiles(files)
    }}
  />
)
