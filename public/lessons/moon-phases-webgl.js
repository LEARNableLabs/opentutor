import {
  ArrowHelper, BufferGeometry, Color, DirectionalLight, LineLoop, LineBasicMaterial,
  Mesh, MeshBasicMaterial, MeshLambertMaterial, OrthographicCamera, Scene,
  SphereGeometry, Vector3, WebGLRenderer,
} from '../vendor/three/three.module.min.js';

export function orbitRenderer(canvas, context) {
  const scene = new Scene();
  scene.background = new Color(0x152633);
  const renderer = new WebGLRenderer({ canvas, context, antialias: true });
  const camera = new OrthographicCamera(-6, 6, 3.1, -3.1, 0.1, 40);
  camera.position.set(0, -7, 13);
  camera.lookAt(0, 0, 0);

  // #363: parallel sunlight keeps the illuminated hemisphere fixed as the Moon orbits.
  const sunlight = new DirectionalLight(0xffedbb, 2.6);
  sunlight.position.set(10, 0, 0);
  scene.add(sunlight);

  const sphere = (radius, material) => {
    const body = new Mesh(new SphereGeometry(radius, 40, 24), material);
    scene.add(body);
    return body;
  };
  sphere(0.78, new MeshLambertMaterial({ color: 0x579dbd, emissive: 0x1d3f54 }));
  const moon = sphere(0.33, new MeshLambertMaterial({ color: 0xd8cea6, emissive: 0x374657 }));
  sphere(0.66, new MeshBasicMaterial({ color: 0xffcc65 })).position.x = 5.05;

  const circle = (radius, color) => {
    const vertices = Array.from({ length: 96 }, (_, index) => {
      const angle = index * Math.PI / 48;
      return new Vector3(radius * Math.cos(angle), radius * Math.sin(angle), 0);
    });
    const line = new LineLoop(new BufferGeometry().setFromPoints(vertices), new LineBasicMaterial({ color }));
    scene.add(line);
    return line;
  };
  circle(2.65, 0x8da2af);
  const target = circle(0.47, 0xffcc65);
  target.position.y = 2.65;
  for (const y of [-0.7, 0, 0.7]) {
    scene.add(new ArrowHelper(new Vector3(-1, 0, 0), new Vector3(4.15, y, 0), 0.95, 0xffcc65, 0.2, 0.13));
  }

  return {
    draw(position, predicting) {
      moon.position.set(position.x * 2.65, position.y * 2.65, 0);
      target.visible = predicting;
      renderer.render(scene, camera);
    },
    dispose() {
      scene.traverse(({ geometry, material }) => {
        geometry?.dispose();
        material?.dispose();
      });
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
