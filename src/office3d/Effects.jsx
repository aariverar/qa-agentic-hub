import React from 'react';
import { Bloom, EffectComposer, N8AO, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';

// Acabado de imagen: oclusión ambiental suave, un toque de bloom en pantallas y lámparas, viñeta y tono cinematográfico.
export default function Effects({ theme, ao }) {
  return (
    <EffectComposer multisampling={4} enableNormalPass={false}>
      {ao ? <N8AO aoRadius={1.1} distanceFalloff={1.2} intensity={2.4} quality="medium" /> : <></>}
      <Bloom mipmapBlur intensity={theme.bloom} luminanceThreshold={theme.bloomThreshold} luminanceSmoothing={0.25} />
      <Vignette offset={0.3} darkness={0.5} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
}
