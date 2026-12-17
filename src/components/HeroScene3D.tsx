import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

function createLaptopScreenTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 640;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 1024, 640);
  grad.addColorStop(0, '#070D1D');
  grad.addColorStop(1, '#0E172E');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 640);

  // Subtle grid
  ctx.strokeStyle = 'rgba(59, 130, 246, 0.08)';
  ctx.lineWidth = 1;
  for (let x = 0; x < 1024; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 640);
    ctx.stroke();
  }
  for (let y = 0; y < 640; y += 48) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(1024, y);
    ctx.stroke();
  }

  // Top bar in desktop viewport
  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  ctx.fillRect(28, 24, 968, 52);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.strokeRect(28, 24, 968, 52);

  ctx.fillStyle = '#F1F5F9';
  ctx.font = '600 20px sans-serif';
  ctx.fillText('LinkPhone PRO Ishchi Maydoni', 52, 57);

  ctx.fillStyle = '#38BDF8';
  ctx.font = '500 15px monospace';
  ctx.fillText('PIXEL 9 PRO · WEBRTC ULANGAN · 60 FPS', 610, 56);

  // Mirrored Android frame inside laptop window
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.roundRect(54, 104, 260, 492, 24);
  ctx.fill();
  ctx.strokeStyle = '#3B82F6';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Phone UI inside laptop mirror
  const phoneGrad = ctx.createLinearGradient(68, 120, 300, 580);
  phoneGrad.addColorStop(0, '#172554');
  phoneGrad.addColorStop(1, '#312E81');
  ctx.fillStyle = phoneGrad;
  ctx.beginPath();
  ctx.roundRect(68, 120, 232, 460, 16);
  ctx.fill();

  ctx.fillStyle = '#E2E8F0';
  ctx.font = '600 18px sans-serif';
  ctx.fillText('14:28', 88, 156);
  ctx.fillStyle = '#93C5FD';
  ctx.font = '500 13px monospace';
  ctx.fillText('91% QUYILMOQDA', 165, 155);

  // App tiles inside mirrored screen
  const tileColors = ['#2563EB', '#4F46E5', '#0EA5E9', '#0284C7'];
  for (let i = 0; i < 4; i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    ctx.fillStyle = tileColors[i];
    ctx.beginPath();
    ctx.roundRect(90 + col * 98, 210 + row * 94, 82, 74, 14);
    ctx.fill();
  }

  // Right telemetry & file queue panels
  ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
  ctx.beginPath();
  ctx.roundRect(344, 104, 652, 232, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 14px sans-serif';
  ctx.fillText('JONLI QO‘NG‘IROQ VA BILDIRISHNOMALAR', 372, 142);

  ctx.fillStyle = '#E2E8F0';
  ctx.font = '600 20px sans-serif';
  ctx.fillText('Kiruvchi qo‘ng‘iroq · +1 (555) 014-2890', 372, 186);
  ctx.fillStyle = '#94A3B8';
  ctx.font = '400 16px sans-serif';
  ctx.fillText('SMS · 6 xonali kod orqali xavfsiz ulanish tasdiqlandi', 372, 232);
  ctx.fillText('ADB / scrcpy boshqaruv kanali faol · 14 ms kechikish', 372, 274);

  ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
  ctx.beginPath();
  ctx.roundRect(344, 360, 652, 236, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.stroke();

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 14px sans-serif';
  ctx.fillText('IKKI TOMONLAMA FAYL ALMASHINUVI', 372, 398);
  ctx.fillStyle = '#38BDF8';
  ctx.fillRect(372, 434, 480, 10);
  ctx.fillStyle = 'rgba(51, 65, 85, 0.6)';
  ctx.fillRect(852, 434, 112, 10);
  ctx.fillStyle = '#E2E8F0';
  ctx.font = '500 16px monospace';
  ctx.fillText('release-build-arm64.apk · 28.4 MB · SHA-256 TEKSHIRILDI', 372, 482);
  ctx.fillStyle = '#94A3B8';
  ctx.fillText('ubuntu-diagnostics.tar.gz · 4.2 MB · YAKUNLANDI', 372, 526);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAniso;
  return texture;
}

function createPhoneScreenTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 512, 1024);
  grad.addColorStop(0, '#0F172A');
  grad.addColorStop(0.5, '#1E1B4B');
  grad.addColorStop(1, '#0B1120');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 1024);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '600 44px sans-serif';
  ctx.fillText('14:28', 48, 110);

  ctx.fillStyle = '#60A5FA';
  ctx.font = '500 22px monospace';
  ctx.fillText('LINKPHONE KO‘PRIGI FAOL', 48, 160);

  // Clean Material card
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.beginPath();
  ctx.roundRect(36, 220, 440, 260, 28);
  ctx.fill();
  ctx.strokeStyle = 'rgba(96, 165, 250, 0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#E2E8F0';
  ctx.font = '600 28px sans-serif';
  ctx.fillText('Ubuntu noutbukiga ulangan', 64, 285);
  ctx.fillStyle = '#94A3B8';
  ctx.font = '400 20px sans-serif';
  ctx.fillText('Ekran aks ettirish: Ruxsat berilgan', 64, 340);
  ctx.fillText('Masofaviy boshqaruv: Ruxsat berilgan', 64, 380);
  ctx.fillText('Bildirishnomalar: Yoqilgan', 64, 420);

  // App icons grid
  const palette = ['#2563EB', '#4F46E5', '#0EA5E9', '#3B82F6', '#6366F1', '#0284C7'];
  for (let i = 0; i < 6; i++) {
    const col = i % 3;
    const row = Math.floor(i / 3);
    ctx.fillStyle = palette[i];
    ctx.beginPath();
    ctx.roundRect(48 + col * 144, 548 + row * 148, 120, 120, 26);
    ctx.fill();
  }

  // Gesture bar
  ctx.fillStyle = 'rgba(226, 232, 240, 0.65)';
  ctx.beginPath();
  ctx.roundRect(176, 978, 160, 8, 4);
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAniso;
  return texture;
}

export function HeroScene3D() {
  const mountRef = useRef<HTMLDivElement>(null);
  const [contextLost, setContextLost] = useState(false);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 480;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const handleLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleRestored = () => setContextLost(false);
    renderer.domElement.addEventListener('webglcontextlost', handleLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleRestored);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x060913, 0.045);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
    camera.position.set(0.4, 2.3, 6.9);
    camera.lookAt(0.1, 0.35, 0);

    // 3-Point Studio Lighting + Hemisphere Fill
    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.75);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff4e6, 2.2);
    keyLight.position.set(4.5, 6.5, 5.0);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -5;
    keyLight.shadow.camera.right = 5;
    keyLight.shadow.camera.top = 5;
    keyLight.shadow.camera.bottom = -5;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x6366f1, 1.8);
    rimLight.position.set(-5.0, 3.5, -4.0);
    scene.add(rimLight);

    const fillPoint = new THREE.PointLight(0x3b82f6, 1.6, 14, 2);
    fillPoint.position.set(-1.5, 1.6, 3.2);
    scene.add(fillPoint);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const laptopTex = createLaptopScreenTexture(maxAniso);
    const phoneTex = createPhoneScreenTexture(maxAniso);

    // Shared PBR materials
    const anodizedMetal = new THREE.MeshPhysicalMaterial({
      color: 0x1e293b,
      metalness: 0.88,
      roughness: 0.24,
      clearcoat: 0.35,
      clearcoatRoughness: 0.25,
    });
    const darkTrim = new THREE.MeshStandardMaterial({
      color: 0x090d16,
      metalness: 0.35,
      roughness: 0.65,
    });
    const trackpadMat = new THREE.MeshPhysicalMaterial({
      color: 0x172033,
      metalness: 0.2,
      roughness: 0.14,
      clearcoat: 0.9,
    });
    const accentGlowMat = new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      emissive: 0x3b82f6,
      emissiveIntensity: 1.8,
      roughness: 0.2,
      metalness: 0.1,
    });

    const rig = new THREE.Group();
    scene.add(rig);

    // 1. Composite Ubuntu Laptop Group (Base, Keyboard, Trackpad, Hinge, Lid, Display)
    const laptop = new THREE.Group();
    laptop.position.set(-0.85, -0.45, -0.2);
    laptop.rotation.y = 0.28;
    rig.add(laptop);

    const baseChassis = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.12, 2.15), anodizedMetal);
    baseChassis.position.set(0, 0.06, 0);
    baseChassis.castShadow = true;
    baseChassis.receiveShadow = true;
    laptop.add(baseChassis);

    const keyboardWell = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.02, 1.05), darkTrim);
    keyboardWell.position.set(0, 0.125, -0.28);
    laptop.add(keyboardWell);

    const trackpad = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.015, 0.62), trackpadMat);
    trackpad.position.set(0, 0.125, 0.62);
    laptop.add(trackpad);

    const hinge = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 2.6, 20),
      darkTrim
    );
    hinge.rotation.z = Math.PI / 2;
    hinge.position.set(0, 0.13, -1.02);
    laptop.add(hinge);

    const lidPivot = new THREE.Group();
    lidPivot.position.set(0, 0.14, -1.02);
    lidPivot.rotation.x = -0.22;
    laptop.add(lidPivot);

    const lidBack = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.02, 0.07), anodizedMetal);
    lidBack.position.set(0, 1.01, -0.02);
    lidBack.castShadow = true;
    lidPivot.add(lidBack);

    const screenBezel = new THREE.Mesh(new THREE.BoxGeometry(3.1, 1.92, 0.02), darkTrim);
    screenBezel.position.set(0, 1.01, 0.018);
    lidPivot.add(screenBezel);

    const laptopDisplayMat = new THREE.MeshStandardMaterial({
      map: laptopTex,
      emissiveMap: laptopTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.62,
      roughness: 0.15,
      metalness: 0.05,
    });
    const laptopDisplay = new THREE.Mesh(new THREE.PlaneGeometry(2.94, 1.78), laptopDisplayMat);
    laptopDisplay.position.set(0, 1.01, 0.032);
    lidPivot.add(laptopDisplay);

    // 2. Composite Android Smartphone Group (Frame, Camera Module, Side Buttons, Glass Screen)
    const phone = new THREE.Group();
    phone.position.set(1.85, 0.48, 0.72);
    phone.rotation.set(-0.08, -0.44, 0.05);
    rig.add(phone);

    const phoneChassis = new THREE.Mesh(new THREE.BoxGeometry(0.94, 1.88, 0.09), anodizedMetal);
    phoneChassis.castShadow = true;
    phone.add(phoneChassis);

    const phoneBezel = new THREE.Mesh(new THREE.BoxGeometry(0.88, 1.82, 0.02), darkTrim);
    phoneBezel.position.z = 0.042;
    phone.add(phoneBezel);

    const phoneDisplayMat = new THREE.MeshStandardMaterial({
      map: phoneTex,
      emissiveMap: phoneTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.75,
      roughness: 0.12,
      metalness: 0.05,
    });
    const phoneDisplay = new THREE.Mesh(new THREE.PlaneGeometry(0.83, 1.74), phoneDisplayMat);
    phoneDisplay.position.z = 0.054;
    phone.add(phoneDisplay);

    const sideButton = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.24, 0.03), anodizedMetal);
    sideButton.position.set(0.475, 0.25, 0);
    phone.add(sideButton);

    const cameraBar = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.22, 0.03), darkTrim);
    cameraBar.position.set(0, 0.62, -0.052);
    phone.add(cameraBar);

    // 3. Encrypted Data Link Arc (TubeGeometry + traveling packets)
    const arcCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.3, 0.65, 0.1),
      new THREE.Vector3(0.45, 1.38, 0.55),
      new THREE.Vector3(1.15, 1.15, 0.72),
      new THREE.Vector3(1.65, 0.55, 0.76),
    ]);
    const arcMesh = new THREE.Mesh(
      new THREE.TubeGeometry(arcCurve, 48, 0.018, 12, false),
      new THREE.MeshStandardMaterial({
        color: 0x60a5fa,
        emissive: 0x3b82f6,
        emissiveIntensity: 1.4,
        transparent: true,
        opacity: 0.65,
      })
    );
    rig.add(arcMesh);

    const packetMeshes: THREE.Mesh[] = [];
    const packetGeo = new THREE.SphereGeometry(0.045, 12, 12);
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Mesh(packetGeo, accentGlowMat);
      rig.add(p);
      packetMeshes.push(p);
    }

    // Ground contact grid ring
    const floorRing = new THREE.Mesh(
      new THREE.RingGeometry(2.6, 2.64, 64),
      new THREE.MeshBasicMaterial({
        color: 0x3b82f6,
        transparent: true,
        opacity: 0.2,
        side: THREE.DoubleSide,
      })
    );
    floorRing.rotation.x = -Math.PI / 2;
    floorRing.position.set(0.2, -0.47, 0.1);
    scene.add(floorRing);

    const clock = new THREE.Clock();
    const packetPos = new THREE.Vector3();
    let frameId = 0;
    let disposed = false;

    const pointerTarget = { x: 0, y: 0 };
    const pointerCurrent = { x: 0, y: 0 };
    const onPointerMove = (ev: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      pointerTarget.x = ((ev.clientX - rect.left) / rect.width - 0.5) * 0.24;
      pointerTarget.y = ((ev.clientY - rect.top) / rect.height - 0.5) * 0.14;
    };
    container.addEventListener('pointermove', onPointerMove);

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function tick() {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.1);
      const elapsed = clock.getElapsedTime();

      if (!reducedMotion) {
        phone.position.y = 0.48 + Math.sin(elapsed * 1.4) * 0.08;
        phone.rotation.z = 0.05 + Math.sin(elapsed * 0.9) * 0.03;

        pointerCurrent.x = THREE.MathUtils.damp(pointerCurrent.x, pointerTarget.x, 4, dt);
        pointerCurrent.y = THREE.MathUtils.damp(pointerCurrent.y, pointerTarget.y, 4, dt);
        rig.rotation.y = pointerCurrent.x;
        rig.rotation.x = pointerCurrent.y;

        for (let i = 0; i < packetMeshes.length; i++) {
          const t = (elapsed * 0.35 + i / packetMeshes.length) % 1;
          arcCurve.getPointAt(t, packetPos);
          packetMeshes[i].position.copy(packetPos);
        }
      }

      renderer.render(scene, camera);
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    const onResize = () => {
      if (!container || disposed) return;
      const w = container.clientWidth || 640;
      const h = container.clientHeight || 480;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      container.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', handleLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleRestored);
      laptopTex.dispose();
      phoneTex.dispose();
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  if (contextLost) {
    return (
      <div className="w-full h-full flex items-center justify-center rounded-2xl border border-slate-800 bg-[#0B1120] p-8 text-center">
        <div className="space-y-2">
          <p className="text-sm font-medium text-slate-200">3D sahna vaqtincha to‘xtatildi</p>
          <p className="text-xs text-slate-400">
            WebGL konteksti tiklanmoqda. Barcha ulanish va boshqaruv vositalari faol ishlayapti.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      className="w-full h-full min-h-[380px] lg:min-h-[480px] cursor-grab active:cursor-grabbing"
      aria-label="Interaktiv 3D smartfon va noutbuk ulanish sahnasi"
    />
  );
}
