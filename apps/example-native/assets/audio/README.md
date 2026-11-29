# Loop Range demo audio

`moonlight-loop-demo.mp3` is the first 60 seconds of Beethoven's Piano Sonata
No. 14, Op. 27 No. 2, first movement, performed by Paul Pitman for Musopen.

- Composer: Ludwig van Beethoven (1770–1827); composition in the public domain.
- Recording: released into the public domain by Musopen. The source page
  records the worldwide dedication and Wikimedia's archived permission.
- Credit: Paul Pitman / [Musopen](https://musopen.org/).
- [Source and recording permission](https://commons.wikimedia.org/wiki/File:Ludwig_van_Beethoven_-_sonata_no._14_in_c_sharp_minor_%27moonlight%27,_op._27_no._2_-_i._adagio_sostenuto.ogg)
- Retrieved: 2026-11-29.

The excerpt was converted from the source Ogg recording to a stereo 128 kbps
MP3. No other recording or samples were added. The audio's public-domain
status is separate from the repository's code license.

```sh
ffmpeg -i moonlight-source.ogg -t 60 -map_metadata -1 \
  -c:a libmp3lame -b:a 128k -id3v2_version 3 \
  -metadata title='Moonlight Sonata — Loop Range demo' \
  -metadata artist='Paul Pitman / Musopen' \
  -metadata composer='Ludwig van Beethoven' moonlight-loop-demo.mp3
```
