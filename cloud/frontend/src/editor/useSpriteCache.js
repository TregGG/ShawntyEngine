import { useState, useEffect, useCallback, useRef } from 'react';
import { editorApi, parseSpritesheet } from './editorApi';

/**
 * Loads and caches textures (HTMLImageElement + object URLs), spritesheets (frame rects),
 * and object asset definitions so the Viewport and Asset Browser render real game sprites.
 */
export function useSpriteCache(projectId, assets) {
  const [version, setVersion] = useState(0);
  const texturesRef = useRef({});      // textureName -> { url, image }
  const sheetsRef = useRef({});        // sheetName -> { texture, frames }
  const objectsRef = useRef({});       // objectId -> { spritesheet, animations }

  const refresh = useCallback(async () => {
    if (!projectId || !assets) return;

    const objectNames = assets.objects || [];
    const sheetNames = assets.spritesheets || [];
    const textureNames = assets.textures || [];

    const nextObjects = {};
    await Promise.all(
      objectNames.map(async (name) => {
        try {
          const data = await editorApi.getAsset(projectId, 'objects', name);
          nextObjects[name] = {
            spritesheet: data.spritesheet || name,
            animations: data.animations || name,
          };
        } catch { /* ignore missing */ }
      })
    );
    objectsRef.current = nextObjects;

    const nextSheets = {};
    await Promise.all(
      sheetNames.map(async (name) => {
        try {
          const data = await editorApi.getAsset(projectId, 'spritesheets', name);
          nextSheets[name] = parseSpritesheet(data.content, name);
        } catch { /* ignore */ }
      })
    );
    sheetsRef.current = nextSheets;

    const allTexNames = new Set(textureNames);
    Object.values(nextSheets).forEach(s => { if (s.texture) allTexNames.add(s.texture); });

    const nextTextures = { ...texturesRef.current };
    await Promise.all(
      [...allTexNames].map(async (texName) => {
        try {
          const url = await editorApi.fetchTextureBlobUrl(projectId, texName);
          if (!url) return;
          const img = new Image();
          await new Promise((resolve) => {
            img.onload = resolve;
            img.onerror = resolve;
            img.src = url;
          });
          if (nextTextures[texName]?.url) {
            URL.revokeObjectURL(nextTextures[texName].url);
          }
          nextTextures[texName] = { url, image: img };
        } catch { /* ignore */ }
      })
    );
    texturesRef.current = nextTextures;
    setVersion(v => v + 1);
  }, [projectId, assets]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    return () => {
      Object.values(texturesRef.current).forEach(t => {
        if (t?.url) URL.revokeObjectURL(t.url);
      });
    };
  }, []);

  const resolveSprite = useCallback((objectId, frameIndex = 0) => {
    if (!objectId) return null;
    const obj = objectsRef.current[objectId];
    const sheetName = obj?.spritesheet || objectId;
    const sheet = sheetsRef.current[sheetName];
    const texName = sheet?.texture || sheetName;
    const tex = texturesRef.current[texName];
    if (!tex?.image || !tex.image.complete || tex.image.naturalWidth === 0) return null;
    const frame = sheet?.frames?.[frameIndex] || sheet?.frames?.[0] || {
      x: 0,
      y: 0,
      w: tex.image.naturalWidth,
      h: tex.image.naturalHeight,
    };
    return { image: tex.image, url: tex.url, frame, sheetName, textureName: texName, totalFrames: sheet?.frames?.length || 1 };
  }, []);

  return {
    version,
    refresh,
    resolveSprite,
    getTextureUrl: (name) => texturesRef.current[name]?.url || null,
    getSheet: (name) => sheetsRef.current[name] || null,
    getObject: (name) => objectsRef.current[name] || null,
  };
}
