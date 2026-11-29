import type { Track } from 'react-native-audio-browser'
import { Image, Platform } from 'react-native'

export const LOOP_RANGE_DEMO_ID = 'loop-range-demo'

const source = Image.resolveAssetSource(
  require('../../assets/audio/moonlight-loop-demo.mp3')
)
if (!source) throw new Error('The bundled Loop Range demo audio is missing')

// Metro returns an HTTP URL; Android release bundles use a raw resource name.
const uri =
  Platform.OS === 'android' && !source.uri.includes(':')
    ? `android.resource://com.audiobrowserexample/raw/${source.uri}`
    : source.uri

export const loopRangeDemo: Track = {
  id: LOOP_RANGE_DEMO_ID,
  src: uri,
  title: 'Moonlight Sonata',
  artist: 'Paul Pitman / Musopen',
  subtitle: '60-second public-domain excerpt · Try Loop Range',
  live: false
}

export const LOOP_RANGE_DEMO_SOURCE =
  'https://commons.wikimedia.org/wiki/File:Ludwig_van_Beethoven_-_sonata_no._14_in_c_sharp_minor_%27moonlight%27,_op._27_no._2_-_i._adagio_sostenuto.ogg'
