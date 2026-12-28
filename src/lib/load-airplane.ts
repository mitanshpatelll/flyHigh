import { Asset } from "expo-asset";
import "fast-text-encoding";
import { Platform } from "react-native";
import {
    GLTFLoader,
    type GLTFParser,
} from "three/addons/loaders/GLTFLoader.js";
import * as THREE from "three/webgpu";
 
// GLTFLoader wraps embedded images in a Blob, which React Native can't create
// from raw bytes. react-native-webgpu can decode the bytes directly instead.
const embeddedTextures = (parser: GLTFParser) => ({
  name: "RN_embedded_textures",
  loadTexture(index: number): Promise<THREE.Texture> | null {
    const imageIndex = parser.json.textures[index].source;
    const bufferView = parser.json.images[imageIndex]?.bufferView;
    if (bufferView === undefined) return null;
 
    return (async () => {
      const bytes: ArrayBuffer = await parser.getDependency(
        "bufferView",
        bufferView,
      );
      const bitmap = await createImageBitmap(bytes, {
        premultiplyAlpha: "none",
      });
      const texture = new THREE.Texture(bitmap);
      texture.flipY = false;
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.needsUpdate = true;
      return texture;
    })();
  },
});
 
export async function loadAirplane() {
  const url = Asset.fromModule(
    require("@/assets/models/airplane.glb"),
  ).uri;
  const loader = new GLTFLoader();
  // Browsers can unpack the textures themselves; only phones need this
  if (Platform.OS !== "web") loader.register(embeddedTextures);
  const { scene: model } = await loader.loadAsync(url);
 
  // Resize and center it, since models come in very different sizes
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const scale = 0.8 / Math.max(size.x, size.y, size.z);
  model.scale.setScalar(scale);
  model.position.copy(center).multiplyScalar(-scale);
 
  const plane = new THREE.Group();
  plane.add(model);
  return plane;
}
 