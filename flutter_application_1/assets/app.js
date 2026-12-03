let scene, camera, renderer, controls, object3D;
let capMesh = null;
let liquidMesh = null;
let isCapVisible = false;
let areLabelsVisible = true;
let currentCapColor = '#e74c3c';
let currentBodyOpacity = 1.0;
let liquidType = 'none';
let maxCapacityMl = 1000;
let liquidVolumeMl = 750;
let modelBounds = { minY: 0, maxY: 100 };
let liquidClipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);

let annotationPoints = [];
let drawnLines = [];
let activeModel = '';
let activeModelTitle = '';
let activeModelCategory = 'lainnya';

function toggleLeftPanel() {
    const panel = document.getElementById('left-panel');
    const btn = document.getElementById('toggle-left-btn');
    if (!panel) return;
    const isHidden = panel.style.display === 'none';
    panel.style.display = isHidden ? 'flex' : 'none';
    if (btn) btn.innerText = isHidden ? 'Info: ON' : 'Info: OFF';
}

function toggleRightPanel() {
    const panel = document.getElementById('right-panel');
    const btn = document.getElementById('toggle-right-btn');
    const leftPanel = document.getElementById('left-panel');
    const leftBtn = document.getElementById('toggle-left-btn');
    if (!panel) return;

    const willShow = panel.style.display === 'none';
    panel.style.display = willShow ? 'flex' : 'none';
    if (btn) {
        btn.innerText = willShow ? 'Tutup Tools' : 'Tools';
        btn.classList.toggle('active-pill', willShow);
    }

    if (window.innerWidth < 900 && leftPanel) {
        if (willShow) {
            leftPanel.style.display = 'none';
            if (leftBtn) leftBtn.innerText = 'Info: OFF';
            const tuner = document.getElementById('user-manual-tuner-ui');
            if (tuner) tuner.style.display = 'none';
        } else {
            leftPanel.style.display = 'flex';
            if (leftBtn) leftBtn.innerText = 'Info: ON';
        }
    }
}

function toggleLabels() {
    areLabelsVisible = !areLabelsVisible;
    drawnLines.forEach(obj => { obj.visible = areLabelsVisible; });
    const btn = document.getElementById('toggle-labels-btn');
    if (btn) {
        btn.innerText = areLabelsVisible ? 'Ukur: ON' : 'Ukur: OFF';
        btn.classList.toggle('active-pill', areLabelsVisible);
    }
    updateLabels();
}

// =========================================================================
// DETEKSI KAPASITAS MAKSIMAL (ML) + OPACITY & SIMULASI AIR / MINYAK
// =========================================================================
function detectCapacityMl(filename, title, size) {
    const text = `${title || ''} ${filename || ''}`.toLowerCase().replace(/[_-]/g, ' ');

    // 0.5 Liter / 05 Liter
    if (/\b0[.,]?5\s*(liter|ltr|l)\b/.test(text)) return 500;

    // Liter (contoh: 5 liter, 20 liter, 4 liter, 1 liter)
    const literMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:liter|ltr)\b/);
    if (literMatch) {
        const val = parseFloat(literMatch[1].replace(',', '.'));
        if (val > 0) return Math.round(val * 1000);
    }

    // ml / cc (contoh: 300 cc, 250cc, 50 ml, 100 cc)
    const mlMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:ml|cc)\b/);
    if (mlMatch) {
        const val = parseFloat(mlMatch[1].replace(',', '.'));
        if (val > 0) return Math.round(val);
    }

    // Kode botol M250, M500, M1000, M 1000
    const mMatch = text.match(/\bm\s*(\d+)\b/);
    if (mMatch) {
        const val = parseInt(mMatch[1], 10);
        if (val > 0) return val;
    }

    // Kg (contoh: 1 kg -> 1000 ml)
    const kgMatch = text.match(/(\d+(?:[.,]\d+)?)\s*kg\b/);
    if (kgMatch) {
        const val = parseFloat(kgMatch[1].replace(',', '.'));
        if (val > 0) return Math.round(val * 1000);
    }

    // Estimasi dari volume 3D bounding box (mm³ -> ml) jika tidak ada angka di nama
    if (size) {
        const isRound = Math.abs(size.x - size.z) / Math.max(size.x, size.z) < 0.15;
        const rawVolMl = isRound
            ? (Math.PI * (size.x / 2) * (size.z / 2) * size.y * 0.78) / 1000
            : (size.x * size.y * size.z * 0.72) / 1000;

        if (rawVolMl >= 1000) return Math.max(1000, Math.round(rawVolMl / 100) * 100);
        if (rawVolMl >= 100) return Math.round(rawVolMl / 10) * 10;
        return Math.max(10, Math.round(rawVolMl / 5) * 5);
    }

    return 1000;
}

function getSliderStep(maxMl) {
    if (maxMl >= 10000) return 100;
    if (maxMl >= 4000) return 50;
    if (maxMl >= 500) return 10;
    if (maxMl >= 100) return 5;
    return 1;
}

function configureLiquidSlider(maxMl) {
    maxCapacityMl = maxMl;
    const step = getSliderStep(maxMl);
    liquidVolumeMl = Math.round((maxMl * 0.75) / step) * step;

    const slider = document.getElementById('liquid-level-slider');
    const label = document.getElementById('liquid-level-label');
    if (slider) {
        slider.min = 0;
        slider.max = maxCapacityMl;
        slider.step = step;
        slider.value = liquidVolumeMl;
    }
    if (label) {
        label.textContent = `${liquidVolumeMl} / ${maxCapacityMl} ml`;
    }
}

function applyOpacity(val) {
    const num = Math.max(10, Math.min(100, Number(val) || 100));
    currentBodyOpacity = num / 100;

    const slider = document.getElementById('opacity-slider');
    const label = document.getElementById('opacity-label');
    if (slider) slider.value = num;
    if (label) label.textContent = num + '%';

    if (object3D && object3D.material) {
        object3D.material.transparent = currentBodyOpacity < 1.0;
        object3D.material.opacity = currentBodyOpacity;
        object3D.material.depthWrite = currentBodyOpacity >= 0.99;
        object3D.material.needsUpdate = true;
    }
}

function setLiquidType(type) {
    liquidType = type;

    document.querySelectorAll('.liquid-btn').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-liquid') === type);
    });

    const levelWrap = document.getElementById('liquid-level-wrap');
    if (levelWrap) {
        levelWrap.style.display = type === 'none' ? 'none' : 'flex';
    }

    if (type !== 'none' && liquidVolumeMl <= 0) {
        const step = getSliderStep(maxCapacityMl);
        liquidVolumeMl = Math.round((maxCapacityMl * 0.75) / step) * step;
    }

    if (liquidMesh) {
        if (type === 'none') {
            liquidMesh.visible = false;
        } else {
            if (type === 'air') {
                liquidMesh.material.color.set('#38bdf8');
                liquidMesh.material.opacity = 0.72;
                liquidMesh.material.roughness = 0.12;
            } else if (type === 'minyak') {
                liquidMesh.material.color.set('#f59e0b');
                liquidMesh.material.opacity = 0.85;
                liquidMesh.material.roughness = 0.18;
            }
            liquidMesh.material.needsUpdate = true;
            updateLiquidLevel(liquidVolumeMl);
        }
    }

    if (type !== 'none' && currentBodyOpacity > 0.6) {
        applyOpacity(45);
    } else if (type === 'none' && currentBodyOpacity < 1.0) {
        applyOpacity(100);
    }
}

function updateLiquidLevel(val) {
    liquidVolumeMl = Math.max(0, Math.min(maxCapacityMl, Number(val) || 0));

    const label = document.getElementById('liquid-level-label');
    const slider = document.getElementById('liquid-level-slider');
    if (label) label.textContent = `${liquidVolumeMl} / ${maxCapacityMl} ml`;
    if (slider) slider.value = liquidVolumeMl;

    const ratio = maxCapacityMl > 0 ? (liquidVolumeMl / maxCapacityMl) : 0;
    const totalH = modelBounds.maxY - modelBounds.minY;
    const fillY = modelBounds.minY + totalH * ratio * 0.86;
    liquidClipPlane.constant = fillY;

    if (liquidMesh) {
        liquidMesh.visible = (liquidType !== 'none' && liquidVolumeMl > 0);
    }
}

function createLiquidMesh(sourceMesh, box) {
    if (liquidMesh) {
        scene.remove(liquidMesh);
        liquidMesh.geometry.dispose();
        liquidMesh.material.dispose();
        liquidMesh = null;
    }

    const liqGeo = sourceMesh.geometry.clone();
    const liqMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.75,
        roughness: 0.15,
        metalness: 0.05,
        side: THREE.DoubleSide,
        clippingPlanes: [liquidClipPlane],
        clipShadows: true
    });

    liquidMesh = new THREE.Mesh(liqGeo, liqMat);
    liquidMesh.rotation.copy(sourceMesh.rotation);
    liquidMesh.position.copy(sourceMesh.position);
    liquidMesh.scale.set(0.95, 0.96, 0.95);
    liquidMesh.visible = (liquidType !== 'none' && liquidVolumeMl > 0);
    liquidMesh.renderOrder = 1;
    sourceMesh.renderOrder = 2;

    scene.add(liquidMesh);
    updateLiquidLevel(liquidVolumeMl);
}

function inferCategory(filename, passedCat) {
    if (passedCat) return passedCat.toLowerCase();
    const f = filename.toLowerCase();
    if (f.includes('cap') || f.includes('tutup') || f === 'produk_baru.stl') return 'tutup';
    if (f.includes('jer')) return 'jerigen';
    if (f.includes('botol') || f.includes('pet_') || f.includes('waterbottle')) return 'botol';
    return 'lainnya';
}

// =========================================================================
// PEMINDAI KHUSUS TUTUP BOTOL (DIAMETER LUAR & DIAMETER DALAM)
// =========================================================================
function analyzeCapDimensions(geometry, matrixWorld, box, size) {
    const od = (size.x + size.z) / 2;
    const outerRadius = od / 2;
    const posAttribute = geometry.attributes.position;
    const v = new THREE.Vector3();

    const yMinScan = box.min.y + size.y * 0.12;
    const yMaxScan = box.max.y - size.y * 0.30;
    let minInnerRadius = Infinity;

    for (let i = 0; i < posAttribute.count; i++) {
        v.fromBufferAttribute(posAttribute, i).applyMatrix4(matrixWorld);
        if (v.y >= yMinScan && v.y <= yMaxScan) {
            const r = Math.hypot(v.x, v.z);
            if (r > outerRadius * 0.35 && r < outerRadius * 0.96) {
                if (r < minInnerRadius) minInnerRadius = r;
            }
        }
    }

    const id = (minInnerRadius !== Infinity) ? (minInnerRadius * 2) : (od * 0.86);
    return { od, id, outerRadius, innerRadius: id / 2 };
}

// =========================================================================
// MESIN PEMINDAI GEOMETRI (KAMAR INDEPENDEN UTUH)
// =========================================================================
function detectHoleAndHandle(geometry, matrixWorld, box, size, filename) {
    const fileLower = filename.toLowerCase();

    if (fileLower === 'jer_1_liter_lebar.stl') {
        const posAttribute = geometry.attributes.position;
        const v = new THREE.Vector3();
        let leftVertices = [], rightVertices = [], centerVertices = [];
        const thresholdX = size.x * 0.15;
        const topThreshold = box.max.y - (size.y * 0.3);
        for (let i = 0; i < posAttribute.count; i++) {
            v.fromBufferAttribute(posAttribute, i).applyMatrix4(matrixWorld);
            if (v.y > topThreshold) {
                if (v.x < -thresholdX) leftVertices.push(v.clone());
                else if (v.x > thresholdX) rightVertices.push(v.clone());
                else centerVertices.push(v.clone());
            }
        }
        function analyzeCluster(verts) {
            if (verts.length === 0) return null;
            let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, maxY = -Infinity;
            let sumX = 0, sumZ = 0, countTop = 0;
            verts.forEach(vert => {
                if (vert.y > maxY) maxY = vert.y;
                if (vert.x < minX) minX = vert.x;
                if (vert.x > maxX) maxX = vert.x;
                if (vert.z < minZ) minZ = vert.z;
                if (vert.z > maxZ) maxZ = vert.z;
            });
            verts.forEach(vert => {
                if (vert.y >= maxY - 2.0) { sumX += vert.x; sumZ += vert.z; countTop++; }
            });
            let dx = Math.max(0.1, maxX - minX);
            let dz = Math.max(0.1, maxZ - minZ);
            return { y: maxY, x: countTop > 0 ? sumX / countTop : (minX + maxX) / 2, z: countTop > 0 ? sumZ / countTop : (minZ + maxZ) / 2, ratio: Math.min(dx, dz) / Math.max(dx, dz), width: dx };
        }
        let candidates = [];
        let l = analyzeCluster(leftVertices); if (l && l.width > 5) candidates.push(l);
        let r = analyzeCluster(rightVertices); if (r && r.width > 5) candidates.push(r);
        let c = analyzeCluster(centerVertices); if (c && c.width > 5) candidates.push(c);

        if (candidates.length === 0) return { drat: new THREE.Vector3(0, box.max.y, 0), handle: new THREE.Vector3(0, box.max.y, 0) };
        if (candidates.length === 1) return { drat: new THREE.Vector3(candidates[0].x, candidates[0].y, candidates[0].z), handle: new THREE.Vector3(candidates[0].x, candidates[0].y, candidates[0].z) };

        candidates.sort((a, b) => Math.abs(1 - a.ratio) - Math.abs(1 - b.ratio));
        let dratCand = candidates[0];
        let remaining = candidates.filter(cand => cand !== dratCand);
        remaining.sort((a, b) => b.y - a.y);
        let handleCand = remaining[0];
        return { drat: new THREE.Vector3(dratCand.x, dratCand.y, dratCand.z), handle: new THREE.Vector3(handleCand.x, handleCand.y, handleCand.z) };
    }

    if (fileLower === 'jerigen_05_liter.stl') {
        const posAttribute = geometry.attributes.position;
        const v = new THREE.Vector3();
        let leftMaxY = -Infinity, rightMaxY = -Infinity;
        for (let i = 0; i < posAttribute.count; i++) {
            v.fromBufferAttribute(posAttribute, i).applyMatrix4(matrixWorld);
            if (v.y > box.max.y - (size.y * 0.6)) {
                if (v.x < -2) { if (v.y > leftMaxY) leftMaxY = v.y; }
                else if (v.x > 2) { if (v.y > rightMaxY) rightMaxY = v.y; }
            }
        }
        let leftVerts = [], rightVerts = [];
        for (let i = 0; i < posAttribute.count; i++) {
            v.fromBufferAttribute(posAttribute, i).applyMatrix4(matrixWorld);
            if (v.x < -2 && v.y >= leftMaxY - 5.0) leftVerts.push(v.clone());
            if (v.x > 2 && v.y >= rightMaxY - 5.0) rightVerts.push(v.clone());
        }
        function analyzeSize(verts, maxY) {
            if (verts.length === 0) return { area: 0, center: new THREE.Vector3(0, maxY, 0) };
            let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
            let sumX = 0, sumZ = 0, count = 0;
            verts.forEach(vert => {
                if (vert.x < minX) minX = vert.x;
                if (vert.x > maxX) maxX = vert.x;
                if (vert.z < minZ) minZ = vert.z;
                if (vert.z > maxZ) maxZ = vert.z;
                if (vert.y >= maxY - 1.5) { sumX += vert.x; sumZ += vert.z; count++; }
            });
            let dx = Math.max(0.1, maxX - minX); let dz = Math.max(0.1, maxZ - minZ);
            return { area: dx * dz, center: new THREE.Vector3(count > 0 ? sumX / count : (minX + maxX) / 2, maxY, count > 0 ? sumZ / count : (minZ + maxZ) / 2) };
        }
        let L = analyzeSize(leftVerts, leftMaxY); let R = analyzeSize(rightVerts, rightMaxY);
        return (L.area > R.area) ? { drat: L.center, handle: R.center } : { drat: R.center, handle: L.center };
    }

    if (fileLower === 'jerigen5_literasia.stl' || fileLower === 'jerigen5 literasia.stl' || fileLower === 'jerigen.stl') {
        const posAttribute = geometry.attributes.position;
        const v = new THREE.Vector3();
        let leftMaxY = -Infinity, rightMaxY = -Infinity;
        for (let i = 0; i < posAttribute.count; i++) {
            v.fromBufferAttribute(posAttribute, i).applyMatrix4(matrixWorld);
            if (v.y > box.max.y - (size.y * 0.4)) {
                if (v.x < -10) { if (v.y > leftMaxY) leftMaxY = v.y; }
                else if (v.x > 10) { if (v.y > rightMaxY) rightMaxY = v.y; }
            }
        }
        let leftVerts = [], rightVerts = [];
        for (let i = 0; i < posAttribute.count; i++) {
            v.fromBufferAttribute(posAttribute, i).applyMatrix4(matrixWorld);
            if (v.x < -10 && v.y >= leftMaxY - 5.0) leftVerts.push(v.clone());
            if (v.x > 10 && v.y >= rightMaxY - 5.0) rightVerts.push(v.clone());
        }
        function analyzeCircularity5L(verts, maxY) {
            if (verts.length === 0) return { ratio: 0, center: new THREE.Vector3(0, maxY, 0) };
            let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
            let sumX = 0, sumZ = 0, count = 0;
            verts.forEach(vert => {
                if (vert.x < minX) minX = vert.x;
                if (vert.x > maxX) maxX = vert.x;
                if (vert.z < minZ) minZ = vert.z;
                if (vert.z > maxZ) maxZ = vert.z;
                if (vert.y >= maxY - 2.0) { sumX += vert.x; sumZ += vert.z; count++; }
            });
            let dx = Math.max(0.1, maxX - minX); let dz = Math.max(0.1, maxZ - minZ);
            return { ratio: Math.min(dx, dz) / Math.max(dx, dz), center: new THREE.Vector3(count > 0 ? sumX / count : (minX + maxX) / 2, maxY, count > 0 ? sumZ / count : (minZ + maxZ) / 2) };
        }
        let L = analyzeCircularity5L(leftVerts, leftMaxY); let R = analyzeCircularity5L(rightVerts, rightMaxY);
        return (Math.abs(1 - L.ratio) < Math.abs(1 - R.ratio)) ? { drat: L.center, handle: R.center } : { drat: R.center, handle: L.center };
    }

    if (fileLower === 'botol_1_liter_panjang.stl' || fileLower === 'botol_pupuk_1_liter.stl' || fileLower === 'botol_m_1000_mk.stl' || fileLower === 'botol_300_cc.stl' || fileLower === 'botol_pet_sambal_jays.stl' || fileLower === 'pet_250cc_barokah.stl' || fileLower === 'botol_50_cc.stl' || fileLower === 'botol_10_cc.stl' || fileLower === 'botol_m250.stl' || fileLower === 'botol_hdpe_100_cc_nok.stl' || fileLower === 'botol_60_cc_vicaris.stl' || fileLower === 'botol_m500.stl' || fileLower === 'botol_hdpe_m1000_petroka.stl') {
        const posAttribute = geometry.attributes.position;
        const v = new THREE.Vector3();
        let maxY = -Infinity;
        for (let i = 0; i < posAttribute.count; i++) {
            v.fromBufferAttribute(posAttribute, i).applyMatrix4(matrixWorld);
            if (v.y > maxY) maxY = v.y;
        }
        let sumX = 0, sumZ = 0, count = 0;
        for (let i = 0; i < posAttribute.count; i++) {
            v.fromBufferAttribute(posAttribute, i).applyMatrix4(matrixWorld);
            if (v.y >= maxY - 2.0) { sumX += v.x; sumZ += v.z; count++; }
        }
        let centerPos = new THREE.Vector3(count > 0 ? sumX / count : 0, maxY, count > 0 ? sumZ / count : 0);
        return { drat: centerPos, handle: centerPos };
    }

    if (fileLower.includes('sos')) {
        const posAttribute = geometry.attributes.position;
        const v = new THREE.Vector3();
        let pts = [];
        const yThresh = box.max.y - (size.y * 0.40);
        for (let i = 0; i < posAttribute.count; i += 3) {
            v.fromBufferAttribute(posAttribute, i).applyMatrix4(matrixWorld);
            if (v.y > yThresh) pts.push(v.clone());
        }
        pts.sort((a, b) => b.y - a.y);
        let bestDrat = null;
        let blockedRegions = [];
        for (let i = 0; i < pts.length; i++) {
            let p = pts[i];
            let isBlocked = false;
            for (let r of blockedRegions) {
                if (Math.abs(p.x - r.x) < 40 && Math.abs(p.z - r.z) < 40) { isBlocked = true; break; }
            }
            if (isBlocked) continue;
            let cluster = pts.filter(pt => Math.abs(pt.x - p.x) < 40 && Math.abs(pt.z - p.z) < 40 && pt.y >= p.y - 15.0);
            if (cluster.length < 10) continue;
            let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
            cluster.forEach(pt => {
                if (pt.x < minX) minX = pt.x; if (pt.x > maxX) maxX = pt.x;
                if (pt.z < minZ) minZ = pt.z; if (pt.z > maxZ) maxZ = pt.z;
            });
            let centerX = (minX + maxX) / 2; let centerZ = (minZ + maxZ) / 2;
            blockedRegions.push({ x: centerX, z: centerZ });
            let ratio = Math.min((maxX - minX), (maxZ - minZ)) / Math.max((maxX - minX), (maxZ - minZ));
            if (ratio > 0.55 && (maxX - minX) > 20 && (maxZ - minZ) > 20) { bestDrat = new THREE.Vector3(centerX, p.y, centerZ); break; }
        }
        if (!bestDrat && blockedRegions.length > 0) bestDrat = new THREE.Vector3(blockedRegions[0].x, box.max.y, blockedRegions[0].z);
        return { drat: bestDrat || new THREE.Vector3(0, box.max.y, 0), handle: new THREE.Vector3(0, box.max.y, 0) };
    }

    if (fileLower === 'jerigen_5_liter_jr.stl') {
        const posAttribute = geometry.attributes.position;
        const v = new THREE.Vector3();
        let leftMaxY = -Infinity, rightMaxY = -Infinity;
        for (let i = 0; i < posAttribute.count; i++) {
            v.fromBufferAttribute(posAttribute, i).applyMatrix4(matrixWorld);
            if (v.y > box.max.y - (size.y * 0.4)) {
                if (v.x < -10) { if (v.y > leftMaxY) leftMaxY = v.y; }
                else if (v.x > 10) { if (v.y > rightMaxY) rightMaxY = v.y; }
            }
        }
        let leftVerts = [], rightVerts = [];
        for (let i = 0; i < posAttribute.count; i++) {
            v.fromBufferAttribute(posAttribute, i).applyMatrix4(matrixWorld);
            if (v.x < -10 && v.y >= leftMaxY - 5.0) leftVerts.push(v.clone());
            if (v.x > 10 && v.y >= rightMaxY - 5.0) rightVerts.push(v.clone());
        }
        function analyzeCircularityJR(verts, maxY) {
            if (verts.length === 0) return { ratio: 0, center: new THREE.Vector3(0, maxY, 0) };
            let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, sumX = 0, sumZ = 0, count = 0;
            verts.forEach(vert => {
                if (vert.x < minX) minX = vert.x; if (vert.x > maxX) maxX = vert.x;
                if (vert.z < minZ) minZ = vert.z; if (vert.z > maxZ) maxZ = vert.z;
                if (vert.y >= maxY - 2.0) { sumX += vert.x; sumZ += vert.z; count++; }
            });
            let dx = Math.max(0.1, maxX - minX); let dz = Math.max(0.1, maxZ - minZ);
            return { ratio: Math.min(dx, dz) / Math.max(dx, dz), center: new THREE.Vector3(count > 0 ? sumX / count : (minX + maxX) / 2, maxY, count > 0 ? sumZ / count : (minZ + maxZ) / 2) };
        }
        let L = analyzeCircularityJR(leftVerts, leftMaxY); let R = analyzeCircularityJR(rightVerts, rightMaxY);
        return (Math.abs(1 - L.ratio) < Math.abs(1 - R.ratio)) ? { drat: L.center, handle: R.center } : { drat: R.center, handle: L.center };
    }

    if (fileLower.includes('jer_20') || fileLower.includes('20_liter')) return { drat: new THREE.Vector3(103.00, box.max.y, 3.00), handle: new THREE.Vector3(103.00, box.max.y, 3.00) };
    if (fileLower.includes('30_liter_chem')) return { drat: new THREE.Vector3(-105.00, 234.69, -3.00), handle: new THREE.Vector3(-105.00, 234.69, -3.00) };
    if (fileLower === 'botol_200_cc.stl') return { drat: new THREE.Vector3(0.35, 70.75, -0.24), handle: new THREE.Vector3(0.35, 70.75, -0.24) };
    if (fileLower === 'botol_100_cc.stl') return { drat: new THREE.Vector3(-0.33, 58.75, 0.02), handle: new THREE.Vector3(-0.33, 58.75, 0.02) };
    if (fileLower === 'jerigen_5_liter_lebar_mk.stl') return { drat: new THREE.Vector3(84.00, 127.25, 2.00), handle: new THREE.Vector3(84.00, 127.25, 2.00) };
    if (fileLower === 'botol_kotak_1_kg.stl') return { drat: new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2), handle: new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2) };
    if (fileLower.includes('pupuk_pet_50_ml')) return { drat: new THREE.Vector3(0.00, 29.50, 0.00), handle: new THREE.Vector3(0.00, 29.50, 0.00) };
    if (fileLower === 'botol_m_100_cc.stl') return { drat: new THREE.Vector3(0.00, box.max.y, 0.00), handle: new THREE.Vector3(0.00, box.max.y, 0.00) };

    const posAttribute = geometry.attributes.position;
    const v = new THREE.Vector3();
    let leftVertices = [], rightVertices = [], centerVertices = [];
    const thresholdX = size.x * 0.15; const topThreshold = box.max.y - (size.y * 0.3);
    for (let i = 0; i < posAttribute.count; i++) {
        v.fromBufferAttribute(posAttribute, i).applyMatrix4(matrixWorld);
        if (v.y > topThreshold) {
            if (v.x < -thresholdX) leftVertices.push(v.clone());
            else if (v.x > thresholdX) rightVertices.push(v.clone());
            else centerVertices.push(v.clone());
        }
    }
    function analyzeClusterGeneral(verts) {
        if (verts.length === 0) return null;
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, maxY = -Infinity;
        let sumX = 0, sumZ = 0, countTop = 0;
        verts.forEach(vert => {
            if (vert.y > maxY) maxY = vert.y;
            if (vert.x < minX) minX = vert.x; if (vert.x > maxX) maxX = vert.x;
            if (vert.z < minZ) minZ = vert.z; if (vert.z > maxZ) maxZ = vert.z;
        });
        verts.forEach(vert => { if (vert.y >= maxY - 2.0) { sumX += vert.x; sumZ += vert.z; countTop++; } });
        let dx = Math.max(0.1, maxX - minX); let dz = Math.max(0.1, maxZ - minZ);
        return { y: maxY, x: countTop > 0 ? sumX / countTop : (minX + maxX) / 2, z: countTop > 0 ? sumZ / countTop : (minZ + maxZ) / 2, ratio: Math.min(dx, dz) / Math.max(dx, dz), width: dx };
    }
    let candidates = [];
    let l = analyzeClusterGeneral(leftVertices); if (l && l.width > 5) candidates.push(l);
    let r = analyzeClusterGeneral(rightVertices); if (r && r.width > 5) candidates.push(r);
    let c = analyzeClusterGeneral(centerVertices); if (c && c.width > 5) candidates.push(c);
    if (candidates.length === 0) return { drat: new THREE.Vector3(0, box.max.y, 0), handle: new THREE.Vector3(0, box.max.y, 0) };
    if (candidates.length === 1) return { drat: new THREE.Vector3(candidates[0].x, candidates[0].y, candidates[0].z), handle: new THREE.Vector3(candidates[0].x, candidates[0].y, candidates[0].z) };
    candidates.sort((a, b) => Math.abs(1 - a.ratio) - Math.abs(1 - b.ratio));
    let dratCand = candidates[0]; let remaining = candidates.filter(cand => cand !== dratCand); remaining.sort((a, b) => b.y - a.y); let handleCand = remaining[0];
    return { drat: new THREE.Vector3(dratCand.x, dratCand.y, dratCand.z), handle: new THREE.Vector3(handleCand.x, handleCand.y, handleCand.z) };
}

function getCapSettings(filename, size) {
    let settings = { radius: size.x * 0.15, height: Math.max(14, size.y * 0.06), offsetY: 1.5 };
    const fileLower = filename.toLowerCase();

    if (fileLower === 'jerigen5_literasia.stl' || fileLower === 'jerigen5 literasia.stl' || fileLower === 'jerigen.stl') {
        settings.radius = 26.0; settings.height = 22; settings.offsetY = 1.5;
    } else if (fileLower === 'botol_pupuk_1_liter.stl') {
        settings.radius = 26.0; settings.height = 30; settings.offsetY = 2.5;
    } else if (fileLower === 'botol_m_1000_mk.stl') {
        settings.radius = 19.5; settings.height = 22; settings.offsetY = 1.0;
    } else if (fileLower === 'botol_300_cc.stl') {
        settings.radius = 13.5; settings.height = 14; settings.offsetY = 1.0;
    } else if (fileLower === 'botol_200_cc.stl') {
        settings.radius = 12.0; settings.height = 14.0; settings.offsetY = 1.0;
    } else if (fileLower === 'botol_pet_sambal_jays.stl') {
        settings.radius = 28.2; settings.height = 20; settings.offsetY = 3.5;
    } else if (fileLower === 'botol_100_cc.stl') {
        settings.radius = 12.1; settings.height = 14.5; settings.offsetY = 1.0;
    } else if (fileLower === 'pet_250cc_barokah.stl') {
        settings.radius = 17.2; settings.height = 16; settings.offsetY = 1.5;
    } else if (fileLower === 'botol_50_cc.stl') {
        settings.radius = 12.4; settings.height = 13.5; settings.offsetY = 1.5;
    } else if (fileLower === 'botol_10_cc.stl') {
        settings.radius = 8.8; settings.height = 12.0; settings.offsetY = 1.0;
    } else if (fileLower === 'botol_m250.stl') {
        settings.radius = 17.0; settings.height = 15.0; settings.offsetY = 1.0;
    } else if (fileLower === 'botol_hdpe_100_cc_nok.stl') {
        settings.radius = 13.4; settings.height = 14.5; settings.offsetY = 1.0;
    } else if (fileLower === 'botol_60_cc_vicaris.stl') {
        settings.radius = 12.7; settings.height = 14.0; settings.offsetY = 1.0;
    } else if (fileLower.includes('botol_pupuk_pet_50_ml')) {
        settings.radius = 18.5; settings.height = 14.0; settings.offsetY = 1.5;
    } else if (fileLower === 'botol_m500.stl') {
        settings.radius = 17.0; settings.height = 18.0; settings.offsetY = 1.0;
    } else if (fileLower === 'botol_m_100_cc.stl') {
        settings.radius = 16.0; settings.height = 14.0; settings.offsetY = 1.0;
    } else if (fileLower === 'botol_kotak_1_kg.stl') {
        settings.radius = 43.5; settings.height = 35.0; settings.offsetY = 1.0;
    } else if (fileLower === 'jerigen_5_liter_jr.stl' || fileLower === 'jerigen_5_liter_lebar_mk.stl') {
        settings.radius = 26.0; settings.height = 22.0; settings.offsetY = 1.5;
    } else if (fileLower === 'botol_hdpe_m1000_petroka.stl') {
        settings.radius = 19.5; settings.height = 20.0; settings.offsetY = 1.5;
    } else if (fileLower.includes('sos')) {
        settings.radius = 25.0; settings.height = 30.0; settings.offsetY = 1.0;
    } else if (fileLower.includes('jer_20') || fileLower.includes('20_liter')) {
        settings.radius = 37.6; settings.height = 35.0; settings.offsetY = 1.0;
    } else if (fileLower.includes('30_liter_chem')) {
        settings.radius = 42.0; settings.height = 35.0; settings.offsetY = 17.5;
    } else if (fileLower === 'waterbottle.stl') {
        settings.radius = 15.0; settings.height = 18;
    } else if (fileLower === 'jer_1_liter_lebar.stl') {
        settings.radius = 18.0; settings.height = 18; settings.offsetY = 1.5;
    } else if (fileLower === 'jerigen_05_liter.stl') {
        settings.radius = 19.5; settings.height = 22; settings.offsetY = 1.5;
    } else if (fileLower === 'botol_1_liter_panjang.stl') {
        settings.radius = 19.5; settings.height = 24; settings.offsetY = 0.5;
    } else if (fileLower === 'jerigen_30_liter_chem.stl') {
        settings.radius = 18.0; settings.height = 20;
    }
    return settings;
}

// =========================================================================
// JOYSTICK TWEAK POSITION (LIGHT GLASS COMPACT)
// =========================================================================
if (!document.getElementById('tuner-styles')) {
    const style = document.createElement('style');
    style.id = 'tuner-styles';
    style.innerHTML = `
        .tuner-btn {
            background: #f1f5f9;
            border: 1px solid #cbd5e1;
            color: #0f172a;
            border-radius: 10px;
            cursor: pointer;
            display: flex;
            align-items: center;
            justify-content: center;
            height: 38px;
            transition: all 0.15s ease;
        }
        .tuner-btn:active { transform: scale(0.92); background: #e0f2fe; border-color: #0284c7; }
        .tuner-action-btn {
            padding: 9px 14px;
            border-radius: 9px;
            font-weight: 700;
            font-size: 11.5px;
            border: none;
            cursor: pointer;
            font-family: inherit;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 5px;
        }
        .btn-reset { background: #f1f5f9; color: #334155; border: 1px solid #e2e8f0; }
        .btn-save { background: linear-gradient(135deg, #10b981, #059669); color: #fff; }
    `;
    document.head.appendChild(style);
}

function toggleUserManualTuner() {
    let div = document.getElementById('user-manual-tuner-ui');
    if (!div) {
        div = document.createElement('div');
        div.id = 'user-manual-tuner-ui';
        div.style.position = 'fixed';
        div.style.bottom = '14px';
        div.style.left = '50%';
        div.style.transform = 'translateX(-50%)';
        div.style.background = 'rgba(255, 255, 255, 0.96)';
        div.style.backdropFilter = 'blur(20px)';
        div.style.webkitBackdropFilter = 'blur(20px)';
        div.style.border = '1px solid #cbd5e1';
        div.style.padding = '14px 16px';
        div.style.borderRadius = '20px';
        div.style.boxShadow = '0 16px 40px rgba(15, 23, 42, 0.16)';
        div.style.fontFamily = 'Inter, system-ui, sans-serif';
        div.style.zIndex = '9999';
        div.style.width = '260px';

        const iconUp = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>`;
        const iconDown = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M19 12l-7 7-7-7"/></svg>`;
        const iconLeft = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>`;
        const iconRight = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M12 5l7 7-7 7"/></svg>`;

        div.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                <span style="color:#0f172a; font-size:12px; font-weight:800; letter-spacing:0.6px;">POSISI TUTUP</span>
                <button onclick="document.getElementById('user-manual-tuner-ui').style.display='none'" style="background:#f1f5f9; border:none; border-radius:7px; color:#64748b; cursor:pointer; font-size:14px; width:24px; height:24px;">✕</button>
            </div>
            <div style="display:flex; align-items:center; justify-content:center; gap:12px;">
                <div style="display:grid; grid-template-columns: repeat(3, 38px); gap:5px;">
                    <div></div>
                    <button class="tuner-btn" id="btn-user-up">${iconUp}</button>
                    <div></div>
                    <button class="tuner-btn" id="btn-user-left">${iconLeft}</button>
                    <div style="display:flex; align-items:center; justify-content:center; color:#94a3b8; font-size:10px; font-weight:800;">X/Z</div>
                    <button class="tuner-btn" id="btn-user-right">${iconRight}</button>
                    <div></div>
                    <button class="tuner-btn" id="btn-user-down">${iconDown}</button>
                    <div></div>
                </div>
                <div style="width:1px; height:80px; background:#e2e8f0;"></div>
                <div style="display:flex; flex-direction:column; gap:5px;">
                    <button class="tuner-btn" id="btn-user-y-up" style="width:40px;">${iconUp}</button>
                    <div style="text-align:center; color:#94a3b8; font-size:10px; font-weight:800;">Y</div>
                    <button class="tuner-btn" id="btn-user-y-down" style="width:40px;">${iconDown}</button>
                </div>
            </div>
            <div id="live-kordinat" style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:6px; margin-top:10px; text-align:center; color:#0284c7; font-family:monospace; font-size:11.5px; font-weight:700;">
                X: 0.0  Y: 0.0  Z: 0.0
            </div>
            <div style="display:flex; gap:8px; margin-top:10px;">
                <button class="tuner-action-btn btn-reset" id="btn-user-reset" style="flex:1;">Reset</button>
                <button class="tuner-action-btn btn-save" id="btn-user-save" style="flex:1.4;">Simpan</button>
            </div>
        `;
        document.body.appendChild(div);

        const step = 0.5;
        const updateCoords = () => {
            if (capMesh) {
                document.getElementById('live-kordinat').innerHTML = `X: ${capMesh.position.x.toFixed(1)}  Y: ${capMesh.position.y.toFixed(1)}  Z: ${capMesh.position.z.toFixed(1)}`;
            }
        };

        document.getElementById('btn-user-up').onclick = () => { if (capMesh) { capMesh.position.z -= step; updateCoords(); } };
        document.getElementById('btn-user-down').onclick = () => { if (capMesh) { capMesh.position.z += step; updateCoords(); } };
        document.getElementById('btn-user-left').onclick = () => { if (capMesh) { capMesh.position.x -= step; updateCoords(); } };
        document.getElementById('btn-user-right').onclick = () => { if (capMesh) { capMesh.position.x += step; updateCoords(); } };
        document.getElementById('btn-user-y-up').onclick = () => { if (capMesh) { capMesh.position.y += step; updateCoords(); } };
        document.getElementById('btn-user-y-down').onclick = () => { if (capMesh) { capMesh.position.y -= step; updateCoords(); } };

        document.getElementById('btn-user-save').onclick = () => {
            if (capMesh && activeModel) {
                const pos = { x: capMesh.position.x, y: capMesh.position.y, z: capMesh.position.z };
                localStorage.setItem(`saved_cap_${activeModel}`, JSON.stringify(pos));
                alert(`Posisi Disimpan!\n(X: ${pos.x.toFixed(1)}, Y: ${pos.y.toFixed(1)}, Z: ${pos.z.toFixed(1)})`);
            }
        };

        document.getElementById('btn-user-reset').onclick = () => {
            if (activeModel) {
                localStorage.removeItem(`saved_cap_${activeModel}`);
                alert('Posisi dikembalikan ke default sistem.');
                init3D(activeModel, activeModelCategory);
            }
        };
    }

    if (div.style.display === 'none') {
        div.style.display = 'block';
        if (!isCapVisible) { document.getElementById('toggle-cap').click(); }
        if (capMesh) {
            document.getElementById('live-kordinat').innerHTML = `X: ${capMesh.position.x.toFixed(1)}  Y: ${capMesh.position.y.toFixed(1)}  Z: ${capMesh.position.z.toFixed(1)}`;
        }
    } else {
        div.style.display = 'none';
    }
}

function injectManualButtonToUI() {
    const btn = document.getElementById('btn-show-manual-tuner');
    if (btn) btn.onclick = toggleUserManualTuner;
}

function openDashboard(filename, title, category) {
    document.getElementById('page-landing').style.display = 'none';
    document.getElementById('page-dashboard').style.display = 'block';
    document.getElementById('ui-model-name').innerText = title;
    document.getElementById('ui-model-file').innerText = filename;
    document.getElementById('color-picker').value = '#ffffff';

    activeModel = filename.toLowerCase();
    activeModelTitle = title || '';
    activeModelCategory = inferCategory(filename, category);

    isCapVisible = false;
    areLabelsVisible = true;
    liquidType = 'none';
    currentBodyOpacity = 1.0;

    applyOpacity(100);
    setLiquidType('none');

    const labelBtn = document.getElementById('toggle-labels-btn');
    if (labelBtn) {
        labelBtn.innerText = 'Ukur: ON';
        labelBtn.classList.add('active-pill');
    }

    document.getElementById('toggle-cap').checked = false;
    document.getElementById('cap-color-control').style.display = 'none';

    const allowContainerTools = (activeModelCategory === 'jerigen' || activeModelCategory === 'botol');
    const capLabel = document.querySelector('.toggle-cap-label');
    const tunerBtn = document.getElementById('btn-show-manual-tuner');
    const liquidSection = document.getElementById('liquid-section');
    if (capLabel) capLabel.style.setProperty('display', allowContainerTools ? 'inline-flex' : 'none', 'important');
    if (tunerBtn) tunerBtn.style.setProperty('display', allowContainerTools ? 'inline-flex' : 'none', 'important');
    if (liquidSection) liquidSection.style.display = allowContainerTools ? 'flex' : 'none';

    let userTuner = document.getElementById('user-manual-tuner-ui');
    if (userTuner) userTuner.style.display = 'none';

    injectManualButtonToUI();
    setTimeout(() => { init3D(filename, activeModelCategory); }, 120);
}

function closeDashboard() {
    document.getElementById('page-dashboard').style.display = 'none';
    document.getElementById('page-landing').style.display = 'block';

    let userTuner = document.getElementById('user-manual-tuner-ui');
    if (userTuner) userTuner.style.display = 'none';

    activeModel = '';
    if (renderer) {
        document.getElementById('canvas-container').innerHTML = '';
        renderer.dispose();
        renderer = null;
    }
}

function init3D(filename, category) {
    const container = document.getElementById('canvas-container');
    const loading = document.getElementById('loading-overlay');
    loading.style.display = 'flex';
    loading.innerText = 'Memuat Model 3D...';
    loading.style.backgroundColor = 'rgba(255, 255, 255, 0.96)';
    loading.style.color = '#0284c7';

    if (renderer) { container.innerHTML = ''; renderer.dispose(); }

    document.getElementById('labels-container').innerHTML = '';
    annotationPoints = []; drawnLines = []; capMesh = null; liquidMesh = null;

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(42, container.clientWidth / container.clientHeight, 1, 3000);
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.localClippingEnabled = true;
    renderer.domElement.style.touchAction = 'none';
    container.appendChild(renderer.domElement);

    const hemiLight = new THREE.HemisphereLight(0xffffff, 0xcbd5e1, 0.72);
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.85);
    keyLight.position.set(220, 420, 320);
    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.45);
    rimLight.position.set(-240, 120, -260);
    scene.add(hemiLight, keyLight, rimLight);

    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;

    const cat = inferCategory(filename, category);
    const loader = new THREE.STLLoader();
    loader.load(encodeURI('models/' + filename), function (geometry) {
        const material = new THREE.MeshStandardMaterial({
            color: 0xf8fafc,
            roughness: 0.36,
            metalness: 0.08,
            transparent: false,
            opacity: 1.0
        });
        geometry.computeBoundingBox();

        const center = new THREE.Vector3();
        geometry.boundingBox.getCenter(center);
        geometry.translate(-center.x, -center.y, -center.z);

        object3D = new THREE.Mesh(geometry, material);

        const rotModels = ['jerigen.stl', 'waterbottle.stl', 'cube.stl', 'botol_300_cc.stl', 'botol_200_cc.stl', 'botol_100_cc.stl', 'botol_50_cc.stl', 'botol_60_cc_vicaris.stl'];
        if (rotModels.includes(filename)) {
            object3D.rotation.x = -Math.PI / 2;
        } else if (cat === 'tutup') {
            const rawSize = new THREE.Vector3();
            geometry.boundingBox.getSize(rawSize);
            if (rawSize.z < rawSize.x * 0.85 && rawSize.z < rawSize.y * 0.85) {
                object3D.rotation.x = -Math.PI / 2;
            }
        }

        scene.add(object3D);
        object3D.updateMatrixWorld(true);

        const box = new THREE.Box3().setFromObject(object3D);
        const size = new THREE.Vector3();
        box.getSize(size);
        modelBounds = { minY: box.min.y, maxY: box.max.y };

        if (cat === 'tutup') {
            const capDims = analyzeCapDimensions(object3D.geometry, object3D.matrixWorld, box, size);
            document.getElementById('main-dims').innerHTML =
                `<span style="color:#dc2626">Ø Luar: ${capDims.od.toFixed(1)} mm</span>` +
                `<span style="color:#cbd5e1">•</span>` +
                `<span style="color:#0284c7">Ø Dalam: ${capDims.id.toFixed(1)} mm</span>`;
            drawCapDimensionLines(box, size, capDims);
        } else {
            const features = detectHoleAndHandle(object3D.geometry, object3D.matrixWorld, box, size, filename);
            const botolSilinder = ['botol_pupuk_1_liter.stl', 'botol_m_1000_mk.stl', 'waterbottle.stl', 'botol_300_cc.stl', 'botol_200_cc.stl', 'botol_pet_sambal_jays.stl', 'botol_100_cc.stl', 'pet_250cc_barokah.stl', 'botol_50_cc.stl', 'botol_10_cc.stl', 'botol_m250.stl', 'botol_hdpe_100_cc_nok.stl', 'botol_60_cc_vicaris.stl', 'botol_pupuk_pet_50_ml.stl', 'botol_m500.stl', 'botol_m_100_cc.stl', 'botol_hdpe_m1000_petroka.stl'];
            const trafficCones = ['trafic_cone_with_hole.stl', 'trafic_cone_blow.stl'];

            const isRoundShape = Math.abs(size.x - size.z) / Math.max(size.x, size.z) < 0.12;
            const isSilinder = botolSilinder.includes(filename) || trafficCones.includes(filename) || (cat === 'botol' && isRoundShape && !filename.toLowerCase().includes('kotak'));
            const hidePanjang = isSilinder;

            let dimsHTML = '';
            if (isSilinder) {
                dimsHTML = `<span style="color:#0284c7">Ø ${((size.x + size.z) / 2).toFixed(1)} mm</span><span style="color:#cbd5e1">•</span><span style="color:#16a34a">T ${size.y.toFixed(1)} mm</span>`;
            } else {
                dimsHTML = `<span style="color:#dc2626">P ${size.x.toFixed(1)}</span><span style="color:#cbd5e1">×</span><span style="color:#0284c7">L ${size.z.toFixed(1)}</span><span style="color:#cbd5e1">×</span><span style="color:#16a34a">T ${size.y.toFixed(1)} mm</span>`;
            }
            document.getElementById('main-dims').innerHTML = dimsHTML;

            drawDimensionLines(box, size, hidePanjang);
            createDetailedAnnotations(filename, box, size, features, botolSilinder, trafficCones, cat);
            if (cat === 'jerigen' || cat === 'botol') {
                const capMl = detectCapacityMl(filename, activeModelTitle, size);
                configureLiquidSlider(capMl);
                createCapMesh(filename, features, getCapSettings(filename, size));
                createLiquidMesh(object3D, box);
            }
        }

        const maxDim = Math.max(size.x, size.y, size.z);
        camera.position.set(maxDim * 0.72, maxDim * 0.55, maxDim * 2.05);
        controls.target.set(0, 0, 0);
        controls.update();
        loading.style.display = 'none';

        let tuner = document.getElementById('live-kordinat');
        if (tuner && capMesh && document.getElementById('user-manual-tuner-ui').style.display === 'block') {
            tuner.innerHTML = `X: ${capMesh.position.x.toFixed(1)}  Y: ${capMesh.position.y.toFixed(1)}  Z: ${capMesh.position.z.toFixed(1)}`;
        }

    }, undefined, function () {
        loading.innerText = "Error memuat file STL";
        loading.style.backgroundColor = "#fee2e2";
        loading.style.color = "#dc2626";
    });

    window.addEventListener('resize', onWindowResize, false);
    animate();
}

function drawCapDimensionLines(box, size, capDims) {
    const offset = capDims.outerRadius * 0.35;

    function createCapLine(p1, p2, colorCode, labelText) {
        const mat = new THREE.LineBasicMaterial({ color: colorCode });
        const geom = new THREE.BufferGeometry().setFromPoints([p1, p2]);
        const line = new THREE.Line(geom, mat);
        scene.add(line); drawnLines.push(line);

        const midPoint = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);
        const div = document.createElement('div');
        div.className = 'cad-label';
        div.style.borderLeftColor = colorCode;
        div.style.color = colorCode;
        div.innerHTML = labelText;
        document.getElementById('labels-container').appendChild(div);
        annotationPoints.push({ div: div, position: midPoint });
    }

    createCapLine(
        new THREE.Vector3(-capDims.outerRadius, box.max.y + offset * 0.4, 0),
        new THREE.Vector3(capDims.outerRadius, box.max.y + offset * 0.4, 0),
        '#dc2626',
        `Ø LUAR <span>${capDims.od.toFixed(1)}mm</span>`
    );

    createCapLine(
        new THREE.Vector3(-capDims.innerRadius, box.min.y - offset * 0.4, 0),
        new THREE.Vector3(capDims.innerRadius, box.min.y - offset * 0.4, 0),
        '#0284c7',
        `Ø DALAM <span>${capDims.id.toFixed(1)}mm</span>`
    );
}

function createCapMesh(filename, features, config) {
    if (filename === 'trafic_cone_with_hole.stl' || filename === 'trafic_cone_blow.stl' || filename === 'cube.stl') return;

    let fileLower = filename.toLowerCase();
    let capY = features.drat.y - (config.height / 2) + (config.offsetY !== undefined ? config.offsetY : 1.5);
    let exactYModels = ['botol_200_cc.stl', 'botol_100_cc.stl', 'jerigen_5_liter_lebar_mk.stl', 'botol_m_100_cc.stl'];
    if (fileLower.includes('30_liter_chem') || fileLower.includes('pupuk_pet_50_ml') || exactYModels.includes(fileLower)) {
        capY = features.drat.y;
    }

    let startX = features.drat.x;
    let startY = capY;
    let startZ = features.drat.z;

    let savedData = localStorage.getItem(`saved_cap_${fileLower}`);
    if (savedData) {
        try {
            let parsed = JSON.parse(savedData);
            startX = parsed.x; startY = parsed.y; startZ = parsed.z;
        } catch (e) {}
    }

    const capGeometry = new THREE.CylinderGeometry(config.radius, config.radius, config.height, 32);
    const capMaterial = new THREE.MeshStandardMaterial({ color: currentCapColor, roughness: 0.3, metalness: 0.1 });

    capMesh = new THREE.Mesh(capGeometry, capMaterial);
    capMesh.position.set(startX, startY, startZ);
    capMesh.visible = isCapVisible;
    scene.add(capMesh);
}

function toggleCap(checked) {
    isCapVisible = checked;
    if (capMesh) capMesh.visible = isCapVisible;
    document.getElementById('cap-color-control').style.display = checked ? 'flex' : 'none';
}

function applyCapColor(hexValue) {
    currentCapColor = hexValue;
    if (capMesh) capMesh.material.color.set(hexValue);
    document.getElementById('cap-color-picker').value = hexValue;
}

function drawDimensionLines(box, size, hidePanjang) {
    const offset = Math.max(size.x, size.z) * 0.22;

    function createLine(p1, p2, colorCode, labelText) {
        const mat = new THREE.LineBasicMaterial({ color: colorCode });
        const geom = new THREE.BufferGeometry().setFromPoints([p1, p2]);
        const line = new THREE.Line(geom, mat);
        scene.add(line); drawnLines.push(line);

        const midPoint = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);
        const div = document.createElement('div');
        div.className = 'cad-label';
        div.style.borderLeftColor = colorCode;
        div.style.color = colorCode;
        div.innerHTML = labelText;
        document.getElementById('labels-container').appendChild(div);

        annotationPoints.push({ div: div, position: midPoint });
    }

    if (!hidePanjang) {
        createLine(
            new THREE.Vector3(box.min.x, box.min.y, box.max.z + offset),
            new THREE.Vector3(box.max.x, box.min.y, box.max.z + offset),
            '#dc2626',
            `P <span>${size.x.toFixed(1)}mm</span>`
        );
    }
    createLine(
        new THREE.Vector3(box.max.x + offset, box.min.y, box.min.z),
        new THREE.Vector3(box.max.x + offset, box.min.y, box.max.z),
        '#0284c7',
        `${hidePanjang ? 'Ø' : 'L'} <span>${size.z.toFixed(1)}mm</span>`
    );
    createLine(
        new THREE.Vector3(box.min.x - offset, box.min.y, box.max.z),
        new THREE.Vector3(box.min.x - offset, box.max.y, box.max.z),
        '#16a34a',
        `T <span>${size.y.toFixed(1)}mm</span>`
    );
}

function createDetailedAnnotations(filename, box, size, features, botolSilinder, trafficCones, cat) {
    let labelsData = [];
    const drat = features.drat;
    const handle = features.handle;

    const isJerigen = (cat === 'jerigen') || (!botolSilinder.includes(filename) && !trafficCones.includes(filename) && filename !== 'botol_kotak_1_kg.stl' && filename !== 'cube.stl' && cat !== 'lainnya' && cat !== 'botol');

    const valDiameterDalamJerigen = 'Ø ' + (size.x * 0.23).toFixed(1) + 'mm';
    const valDiameterDratJerigen = 'Ø ' + (size.x * 0.26).toFixed(1) + 'mm';
    const valHandleJerigen = (size.x * 0.28).toFixed(1) + 'mm';
    const valDiameterDalamBotol = 'Ø ' + (size.x * 0.35).toFixed(1) + 'mm';
    const valDiameterDratBotol = 'Ø ' + (size.x * 0.38).toFixed(1) + 'mm';
    const fileLower = filename.toLowerCase();

    if (isJerigen) {
        if (!fileLower.includes('20') && !fileLower.includes('30_liter_chem') && !fileLower.includes('5_liter_lebar_mk')) {
            const handleDir = handle.x > 0 ? 1 : -1;
            let handleOffsetY = 10;
            if (filename === 'jer_1_liter_lebar.stl' || filename === 'jerigen_05_liter.stl') handleOffsetY = 2;
            if (filename === 'botol_1_liter_panjang.stl') handleOffsetY = 5;

            const ptHandle = new THREE.Vector3(handle.x, handle.y - handleOffsetY, handle.z);
            labelsData.push({
                title: 'HANDLE',
                val: valHandleJerigen,
                color: '#d97706',
                targetPt: ptHandle,
                labelOffset: ptHandle.clone().add(new THREE.Vector3(handleDir * size.x * 0.45, size.y * 0.14, 0))
            });
        }

        const dratDir = drat.x > 0 ? 1 : -1;
        let ringOffsetY = 12;
        if (filename === 'jer_1_liter_lebar.stl' || filename === 'botol_1_liter_panjang.stl') ringOffsetY = 8;
        if (filename === 'jerigen_05_liter.stl') ringOffsetY = 6;

        const ptDrat = new THREE.Vector3(drat.x, drat.y, drat.z);
        const ptRing = new THREE.Vector3(drat.x, drat.y - ringOffsetY, drat.z);

        labelsData.push({
            title: 'Ø DALAM',
            val: valDiameterDalamJerigen,
            color: '#0284c7',
            targetPt: ptDrat,
            labelOffset: ptDrat.clone().add(new THREE.Vector3(dratDir * size.x * 0.38, size.y * 0.18, 0))
        });
        labelsData.push({
            title: 'Ø DRAT',
            val: valDiameterDratJerigen,
            color: '#ea580c',
            targetPt: ptRing,
            labelOffset: ptRing.clone().add(new THREE.Vector3(dratDir * size.x * 0.55, size.y * 0.02, 0))
        });

        if (filename === 'jerigen5_literAsia.STL' || filename === 'jerigen5 literAsia.STL') {
            labelsData[0].val = '81.0mm';
            labelsData[1].val = 'Ø 55.7mm';
            labelsData[2].val = 'Ø 48.5mm';
        }
    } else if (trafficCones.includes(filename)) {
        labelsData = [{
            title: 'Ø DALAM',
            val: 'Ø ' + (size.x * 0.15).toFixed(1) + 'mm',
            color: '#0284c7',
            targetPt: drat.clone(),
            labelOffset: drat.clone().add(new THREE.Vector3(-size.x * 0.5, size.y * 0.14, 0))
        }];
    } else if (cat === 'botol') {
        labelsData = [
            {
                title: 'Ø DALAM',
                val: valDiameterDalamBotol,
                color: '#0284c7',
                targetPt: drat.clone(),
                labelOffset: drat.clone().add(new THREE.Vector3(-size.x * 0.55, size.y * 0.14, 0))
            },
            {
                title: 'Ø DRAT',
                val: valDiameterDratBotol,
                color: '#ea580c',
                targetPt: new THREE.Vector3(drat.x, drat.y - 8, drat.z),
                labelOffset: drat.clone().add(new THREE.Vector3(size.x * 0.55, size.y * 0.04, 0))
            }
        ];
    }

    labelsData.forEach(data => {
        const dotMat = new THREE.PointsMaterial({ color: data.color, size: 5 });
        const dot = new THREE.Points(new THREE.BufferGeometry().setFromPoints([data.targetPt]), dotMat);
        scene.add(dot);
        drawnLines.push(dot);

        const lineMat = new THREE.LineBasicMaterial({ color: data.color });
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([data.targetPt, data.labelOffset]), lineMat);
        scene.add(line);
        drawnLines.push(line);

        const div = document.createElement('div');
        div.className = 'cad-label';
        div.style.borderLeftColor = data.color;
        div.style.color = data.color;
        div.innerHTML = `${data.title} <span>${data.val}</span>`;
        document.getElementById('labels-container').appendChild(div);

        annotationPoints.push({ div: div, position: data.labelOffset });
    });
}

function updateLabels() {
    if (annotationPoints.length === 0 || !camera) return;

    if (!areLabelsVisible) {
        annotationPoints.forEach(anno => { anno.div.style.display = 'none'; });
        return;
    }

    const widthHalf = window.innerWidth / 2;
    const heightHalf = window.innerHeight / 2;
    const placed = [];

    annotationPoints.forEach(anno => {
        const vector = anno.position.clone().project(camera);
        if (vector.z > 1) {
            anno.div.style.display = 'none';
            return;
        }
        anno.div.style.display = 'block';
        let x = (vector.x * widthHalf) + widthHalf;
        let y = -(vector.y * heightHalf) + heightHalf;

        const w = anno.div.offsetWidth || 72;
        const h = anno.div.offsetHeight || 22;

        x = Math.max(w / 2 + 8, Math.min(window.innerWidth - w / 2 - 8, x));
        y = Math.max(64, Math.min(window.innerHeight - 108, y));

        placed.push({ div: anno.div, x, y, w, h });
    });

    placed.sort((a, b) => a.y - b.y);
    for (let i = 0; i < placed.length; i++) {
        for (let j = 0; j < i; j++) {
            const a = placed[j];
            const b = placed[i];
            const overlapX = Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 4;
            const overlapY = Math.abs(a.y - b.y) < (a.h + b.h) / 2 + 4;
            if (overlapX && overlapY) {
                b.y = a.y + (a.h + b.h) / 2 + 5;
            }
        }
    }

    placed.forEach(p => {
        p.div.style.left = p.x + 'px';
        p.div.style.top = p.y + 'px';
    });
}

function animate() {
    requestAnimationFrame(animate);
    if (controls) controls.update();
    if (renderer && scene && camera) { renderer.render(scene, camera); updateLabels(); }
}

function onWindowResize() {
    const container = document.getElementById('canvas-container');
    if (container && renderer && camera) {
        camera.aspect = container.clientWidth / container.clientHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(container.clientWidth, container.clientHeight);
    }
}

function applyColor(hexValue) {
    if (object3D) object3D.material.color.set(hexValue);
    document.getElementById('color-picker').value = hexValue;
}

function resetView() {
    if (camera && controls && object3D) {
        const box = new THREE.Box3().setFromObject(object3D);
        const size = new THREE.Vector3();
        box.getSize(size);
        const maxDim = Math.max(size.x, size.y, size.z);
        camera.position.set(maxDim * 0.72, maxDim * 0.55, maxDim * 2.05);
        controls.target.set(0, 0, 0);
        controls.update();
    }
}