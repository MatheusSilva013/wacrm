import type { MetadataRoute } from 'next'

/** Lets the CRM be installed on a phone's home screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'SuperClean CRM',
    short_name: 'SuperClean',
    start_url: '/inbox',
    display: 'standalone',
    background_color: '#edf5f7',
    theme_color: '#0f4b55',
    icons: [192, 512].map((size) => ({
      src: `/app-icon-${size}.png`,
      sizes: `${size}x${size}`,
      type: 'image/png',
      purpose: 'any',
    })),
  }
}
