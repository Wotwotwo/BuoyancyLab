(() => {
    'use strict';

    // ==================================================
    // DOM AND CANVAS REFERENCES
    // ==================================================
    const $ = id => document.getElementById(id);
    const canvas = $('tank');
    const ctx = canvas.getContext('2d');
    const graph = $('graph');
    const gx = graph.getContext('2d');
    const splashDuration = 1200;
    const highReDragCoefficient = 1.05;
    const lowSpeedDragTransitionSpeed = 0.25;
    const tankCrossSectionArea = 0.36;
    const deepWaterStartDepth = 1.5;
    const maxDeepWaterFish = 8;
    const maxDeepWaterBubbles = 22;
    const maxDeepWaterParticles = 18;
    // ==================================================
    // FLUID VISUAL AND BEHAVIOR SETTINGS
    // ==================================================
    const fluidVisuals = {
        freshwater: { top: 'rgba(104,194,231,.43)', bottom: 'rgba(25,119,177,.68)', surface: '#1688c7', idleAmplitude: 1.1, idleSpeed: 1.6, splashAmplitude: 1.0, splashSpeed: 14, splashDuration: 1200, drops: 5, rings: 2 },
        seawater: { top: 'rgba(49,163,190,.50)', bottom: 'rgba(12,96,133,.76)', surface: '#1b819b', idleAmplitude: 1.35, idleSpeed: 1.8, splashAmplitude: 1.08, splashSpeed: 15, splashDuration: 1250, drops: 6, rings: 2 },
        oil: { top: 'rgba(231,190,72,.48)', bottom: 'rgba(177,128,35,.72)', surface: '#c48a2e', idleAmplitude: 0.55, idleSpeed: 0.7, splashAmplitude: 0.48, splashSpeed: 7, splashDuration: 1700, drops: 3, rings: 1 },
        honey: { top: 'rgba(231,156,42,.58)', bottom: 'rgba(146,74,20,.82)', surface: '#af641c', idleAmplitude: 0.22, idleSpeed: 0.35, splashAmplitude: 0.22, splashSpeed: 4, splashDuration: 2200, drops: 2, rings: 1 },
        mercury: { top: 'rgba(191,205,211,.65)', bottom: 'rgba(108,125,132,.82)', surface: '#73858c', idleAmplitude: 0.42, idleSpeed: 2.3, splashAmplitude: 0.72, splashSpeed: 11, splashDuration: 950, drops: 4, rings: 2 }
    };

    // ==================================================
    // OBJECT PRESETS
    // ==================================================
    const presets = {
        wood: { name: 'Wood block', mass: 2, volume: 0.004 },
        cork: { name: 'Cork block', mass: 0.48, volume: 0.004 },
        ice: { name: 'Ice block', mass: 3.68, volume: 0.004 },
        plastic: { name: 'Plastic block', mass: 3.8, volume: 0.004 },
        aluminum: { name: 'Aluminum block', mass: 10.8, volume: 0.004 },
        steel: { name: 'Steel block', mass: 31.4, volume: 0.004 },
        rubber: { name: 'Rubber block', mass: 5.2, volume: 0.004 }
    };

    // ==================================================
    // SIMULATION STATE
    // ==================================================
    const simulation = {
        y: 0,
        v: 0,
        cameraY: 0,
        t: 0,
        playing: true,
        last: 0,
        history: [],
        samples: [],
        lastSample: 0,
        splash: null,
        splashPlayed: false,
        deepWaterFishPopulation: 0,
        deepWaterBubblePopulation: 0,
        deepWaterParticlePopulation: 0,
        deepWaterLastDraw: 0
    };

    // ==================================================
    // INPUT CONFIGURATION
    // ==================================================
    const pairedControls = [
        { slider: 'mass', number: 'massValue', openMax: 500, key: 'mass' },
        { slider: 'volume', number: 'volumeValue', openMax: 1, key: 'volume' },
        { slider: 'gravity', number: 'gravityValue', openMax: 100, key: 'gravity' },
        { slider: 'speed', number: 'speedValue', openMax: 4, key: 'speed' }
    ];

    const modelValues = {
        mass: Number($('massValue').value),
        volume: Number($('volumeValue').value),
        gravity: Number($('gravityValue').value),
        speed: Number($('speedValue').value),
        initialVelocity: Number($('initialVelocity')?.value || 0)
    };
    const numericFields = [
        ...pairedControls.map(({ number, key }) => ({
            id: number,
            key,
            label: key === 'speed' ? 'positive simulation speed' : 'positive ' + key
        }))
        ,
        ...($('initialVelocity')
            ? [{ id: 'initialVelocity', key: 'initialVelocity', label: 'initial vertical velocity' }]
            : [])
    ];

    // ==================================================
    // MODEL ACCESSORS
    // ==================================================
    const mass = () => modelValues.mass;
    const volume = () => modelValues.volume;
    const rhoF = () => Number($('fluid').value);
    const fluidVisual = () => fluidVisuals[$('fluid').selectedOptions[0].dataset.color] || fluidVisuals.freshwater;
    function updateFluidColor() {
        const colorName = $('fluid').selectedOptions[0].dataset.color || 'freshwater';
        ['freshwater', 'seawater', 'oil', 'honey', 'mercury'].forEach(name => {
            $('fluid').classList.remove('fluid-' + name);
        });
        $('fluid').classList.add('fluid-' + colorName);
    }
    const fluidViscosity = () => {
        const datasetViscosity = $('fluid').selectedOptions[0].dataset.viscosity;
        return Number(datasetViscosity || 0.001002);
    };
    const gravity = () => modelValues.gravity;
    const rhoO = () => mass() / volume();
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    const fmt = (x, n = 2) => Number(x).toLocaleString('en-US', { maximumFractionDigits: n });
    const impactFroude = speed => speed / Math.sqrt(gravity() * Math.cbrt(volume()));
    function getSplashScale(z, size, impactSpeed) {
        const waterWidth = tankRemoved() ? z.w : z.right - z.left - 6;
        const maximumScale = Math.max(0.45, waterWidth / 92);
        const froudeScale = Math.sqrt(1 + impactFroude(Math.abs(impactSpeed)));
        return clamp(size / 52 * froudeScale, 0.45, maximumScale);
    }
    const tankRemoved = () => $('removeTankToggle').checked;

    // ==================================================
    // INPUT VALIDATION
    // ==================================================
    function readNumericInputs() {
        const values = {};
        for (const { id, key, label } of numericFields) {
            const input = $(id);
            const value = input.valueAsNumber;
            if (!input.value || !input.validity.valid || !Number.isFinite(value)
                || (key !== 'initialVelocity' && value <= 0)) {
                return { values: null, invalidLabel: label };
            }
            values[key] = value;
        }
        return { values, invalidLabel: '' };
    }

    function updatePlayButton() {
        $('play').textContent = simulation.playing ? 'Ⅱ Pause' : '▶ Play';
        $('play').setAttribute('aria-label', simulation.playing ? 'Pause simulation' : 'Play simulation');
    }

    function pauseForInvalidInput(label) {
        simulation.playing = false;
        updatePlayButton();
        $('motionText').textContent = 'Paused: enter a valid ' + label + '.';
    }

    // Canvas sizing for clear rendering.
    function sizeCanvas(target, context) {
        const width = target.clientWidth;
        const height = target.clientHeight;
        const ratio = window.devicePixelRatio || 1;
        const pixelWidth = Math.round(width * ratio);
        const pixelHeight = Math.round(height * ratio);

        if (target.width !== pixelWidth || target.height !== pixelHeight) {
            target.width = pixelWidth;
            target.height = pixelHeight;
        }

        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        return { w: width, h: height };
    }

    // The cube stays to scale in simulation coordinates; only pixels per meter change to fit it.
    function getTankGeometry() {
        const { w, h } = sizeCanvas(canvas, ctx);
        const top = 58;
        const bottom = h - 30;
        const left = w * 0.16;
        const right = w * 0.84;
        const baseSurface = top + (bottom - top) * 0.42;
        const area = tankCrossSectionArea;
        const side = Math.cbrt(volume());
        const scale = Math.min(330, 82 / side);
        const obj = side * scale;

        return { w, h, top, bottom, left, right, baseSurface, obj, area, scale };
    }

    function waterState(y, z) {
        const surfaceRise = tankRemoved() ? 0 : volume() * z.scale / z.area;
        const partialDepth = z.obj - surfaceRise;
        if (partialDepth <= 0) {
            throw new RangeError('The object cross-section must fit inside the tank cross-section.');
        }

        const fullSubmersionY = z.baseSurface - surfaceRise;
        const fraction = y >= fullSubmersionY
            ? 1
            : clamp((y + z.obj - z.baseSurface) / partialDepth, 0, 1);
        return {
            fraction,
            surface: z.baseSurface - surfaceRise * fraction
        };
    }

    // ==================================================
    // PHYSICS CALCULATIONS
    // ==================================================
    function getForcesAt(y, z) {
        const { surface, fraction } = waterState(y, z);
        const displacedVolume = volume() * fraction;

        return {
            surface,
            fraction,
            buoyancy: rhoF() * gravity() * displacedVolume,
            weight: mass() * gravity()
        };
    }

    function resetDeepWaterDecorations() {
        simulation.deepWaterFishPopulation = 0;
        simulation.deepWaterBubblePopulation = 0;
        simulation.deepWaterParticlePopulation = 0;
        simulation.deepWaterLastDraw = performance.now();
    }

    // Start the object at the tank top or place it directly at the water surface.
    function startPosition() {
        const inputValues = readNumericInputs();
        if (!inputValues.values) {
            pauseForInvalidInput(inputValues.invalidLabel);
            return;
        }
        Object.assign(modelValues, inputValues.values);
        resetDeepWaterDecorations();

        const z = getTankGeometry();
        simulation.y = $('dropToggle').checked
            ? z.top
            : z.baseSurface - z.obj;
        simulation.v = modelValues.initialVelocity * z.scale;
        simulation.cameraY = 0;
        simulation.t = 0;
        simulation.samples = [];
        simulation.lastSample = 0;
        simulation.splash = null;
        simulation.splashPlayed = false;
        simulation.last = 0;
        updatePlayButton();
        updateValueLabels();
        updateResults();
        draw();
    }

    function accelerationAt(y, v, z) {
        const current = getForcesAt(y, z);
        const velocity = v / z.scale;
        const side = Math.cbrt(volume());
        const projectedArea = side * side;
        const drag = current.fraction > 0
            ? 12 * fluidViscosity() * side * velocity
                + 0.5 * highReDragCoefficient * rhoF() * projectedArea * velocity
                    * Math.sqrt(velocity * velocity + lowSpeedDragTransitionSpeed * lowSpeedDragTransitionSpeed)
            : 0;
        const net = current.weight - current.buoyancy - drag;
        const floor = z.bottom - z.obj;

        if (!tankRemoved() && y >= floor && v >= 0 && net >= 0) return 0;
        return net / mass() * z.scale;
    }

    function stateDerivative(state, z) {
        return { y: state.v, v: accelerationAt(state.y, state.v, z) };
    }

    function rk4Step(state, dt, z) {
        const k1 = stateDerivative(state, z);
        const k2 = stateDerivative({
            y: state.y + k1.y * dt / 2,
            v: state.v + k1.v * dt / 2
        }, z);
        const k3 = stateDerivative({
            y: state.y + k2.y * dt / 2,
            v: state.v + k2.v * dt / 2
        }, z);
        const k4 = stateDerivative({
            y: state.y + k3.y * dt,
            v: state.v + k3.v * dt
        }, z);

        return {
            y: state.y + dt / 6 * (k1.y + 2 * k2.y + 2 * k3.y + k4.y),
            v: state.v + dt / 6 * (k1.v + 2 * k2.v + 2 * k3.v + k4.v)
        };
    }

    function integrate(dt, z) {
        let remaining = dt;
        let step = dt;
        const floor = z.bottom - z.obj;

        while (remaining > 0) {
            step = Math.min(step, remaining);
            const initial = { y: simulation.y, v: simulation.v };
            const full = rk4Step(initial, step, z);
            const half = rk4Step(rk4Step(initial, step / 2, z), step / 2, z);
            const positionError = Math.abs(half.y - full.y) / (15 * z.scale);
            const velocityError = Math.abs(half.v - full.v) / (15 * z.scale);
            const positionTolerance = 1e-8 + 1e-6 * Math.max(
                Math.abs(initial.y / z.scale),
                Math.abs(half.y / z.scale)
            );
            const velocityTolerance = 1e-8 + 1e-6 * Math.max(
                Math.abs(initial.v / z.scale),
                Math.abs(half.v / z.scale)
            );
            const error = Math.max(positionError / positionTolerance, velocityError / velocityTolerance);

            if (error <= 1) {
                if (!tankRemoved() && half.y >= floor && half.v > 0) {
                    half.y = floor;
                    half.v = 0;
                }

                const after = getForcesAt(half.y, z);
                const before = getForcesAt(initial.y, z);
                if (!simulation.splashPlayed && before.fraction === 0 && after.fraction > 0) {
                    const entryY = z.baseSurface - z.obj;
                    const distanceToSurface = Math.max(0, (entryY - initial.y) / z.scale);
                    const initialVelocity = initial.v / z.scale;
                    const impactSpeed = Math.sqrt(
                        Math.max(0, initialVelocity * initialVelocity + 2 * gravity() * distanceToSurface)
                    );
                    const behavior = fluidVisual();
                    const splashScale = getSplashScale(z, z.obj, impactSpeed);
                    const objectCenterX = z.w / 2;
                    simulation.splash = {
                        x: objectCenterX,
                        y: after.surface,
                        size: z.obj,
                        impactSpeed,
                        scale: splashScale,
                        duration: behavior.splashDuration * Math.max(1, Math.sqrt(splashScale)),
                        startedAt: performance.now(),
                        behavior
                    };
                    simulation.splashPlayed = true;
                }

                simulation.y = half.y;
                simulation.v = half.v;
                remaining = step >= remaining ? 0 : remaining - step;
            }

            // RK4 step-doubling error scales with the fifth power of the step size.
            step = error === 0 ? remaining : step * Math.pow(1 / error, 0.2);
        }

        simulation.t += dt;
        if (simulation.t - simulation.lastSample >= 0.08) {
            const after = getForcesAt(simulation.y, z);
            simulation.samples.push({ t: simulation.t, b: after.buoyancy, w: after.weight });
            if (simulation.samples.length > 180) simulation.samples.shift();
            simulation.lastSample = simulation.t;
        }
    }

    // ==================================================
    // CANVAS VISUAL CUES
    // ==================================================
    // Draw a force arrow.
    function arrow(x, y, length, pointsUp, color, label) {
        const end = y + (pointsUp ? -length : length);
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, end);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x, end);
        ctx.lineTo(x - 6, end + (pointsUp ? 9 : -9));
        ctx.lineTo(x + 6, end + (pointsUp ? 9 : -9));
        ctx.closePath();
        ctx.fill();

        if ($('labelsToggle').checked) {
            ctx.font = 'bold 11px system-ui';
            ctx.textAlign = 'left';
            ctx.fillText(label, x + 9, end + 4);
        }
    }

    function drawFish(x, y, size, direction, opacity, swimPhase = 0, bodyColor = '#287d9b', eyeColor = '#d9f4f7', tilt = 0) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(tilt);
        ctx.scale(direction, 1);
        ctx.globalAlpha = opacity;
        ctx.fillStyle = bodyColor;

        ctx.beginPath();
        ctx.ellipse(0, 0, size, size * 0.48, 0, 0, Math.PI * 2);
        ctx.fill();
        const tailWiggle = Math.sin(swimPhase) * size * 0.13;
        ctx.beginPath();
        ctx.moveTo(-size * 0.72, 0);
        ctx.lineTo(-size * 1.35, -size * 0.55 + tailWiggle);
        ctx.lineTo(-size * 1.35, size * 0.55 + tailWiggle);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = eyeColor;
        ctx.beginPath();
        ctx.arc(size * 0.58, -size * 0.08, Math.max(1, size * 0.09), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#174d65';
        ctx.beginPath();
        ctx.arc(size * 0.6, -size * 0.08, Math.max(0.6, size * 0.045), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }

    // ==================================================
    // NO-TANK BACKGROUND DECORATIONS
    // ==================================================
    function drawDeepWaterDecorations(z, surface) {
        if (!tankRemoved()) {
            resetDeepWaterDecorations();
            return;
        }

        const now = performance.now();
        const elapsed = simulation.deepWaterLastDraw
            ? Math.min((now - simulation.deepWaterLastDraw) / 1000, 0.05)
            : 0;
        simulation.deepWaterLastDraw = now;
        const depth = (simulation.y + z.obj / 2 - surface) / z.scale;
        const depthProgress = clamp((depth - deepWaterStartDepth) / 18, 0, 1);
        const fluidName = $('fluid').selectedOptions[0].dataset.color || 'freshwater';
        const fishTarget = fluidName === 'freshwater' || fluidName === 'seawater'
            ? depthProgress * (maxDeepWaterFish + 3)
            : 0;
        const bubbleTarget = fluidName === 'honey' || fluidName === 'oil'
            ? depthProgress * 18
            : fluidName === 'freshwater' || fluidName === 'seawater'
                ? depthProgress * (maxDeepWaterBubbles + 6)
                : 0;
        const particleTarget = depthProgress * (maxDeepWaterParticles + 8);
        simulation.deepWaterFishPopulation += clamp(
            fishTarget - simulation.deepWaterFishPopulation,
            -0.18 * elapsed,
            0.18 * elapsed
        );
        simulation.deepWaterBubblePopulation += clamp(
            bubbleTarget - simulation.deepWaterBubblePopulation,
            -2.4 * elapsed,
            2.4 * elapsed
        );
        simulation.deepWaterParticlePopulation += clamp(
            particleTarget - simulation.deepWaterParticlePopulation,
            -3 * elapsed,
            3 * elapsed
        );

        if (simulation.deepWaterFishPopulation === 0
            && simulation.deepWaterBubblePopulation === 0
            && simulation.deepWaterParticlePopulation === 0) return;

        const sceneLeft = 0;
        const sceneRight = z.w;
        const sceneTop = 0;
        const sceneBottom = z.h;
        const sceneWidth = sceneRight - sceneLeft;
        const sceneHeight = sceneBottom - sceneTop;
        if (sceneWidth <= 0 || sceneHeight <= 0) return;

        const time = now / 1000;
        ctx.save();
        ctx.translate(0, simulation.cameraY);

        if (fluidName === 'freshwater') {
            for (let i = 0; i < Math.ceil(simulation.deepWaterBubblePopulation); i += 1) {
                const reveal = clamp(simulation.deepWaterBubblePopulation - i, 0, 1);
                const x = sceneLeft + sceneWidth * (0.06 + ((i * 47) % 88) / 100);
                const y = sceneBottom - ((time * (4 + i % 5) + i * 53) % (sceneHeight + 24));
                ctx.globalAlpha = 0.72 * reveal;
                ctx.strokeStyle = 'rgba(236,251,255,.9)';
                ctx.beginPath();
                ctx.arc(x, y, 3 + i % 3, 0, Math.PI * 2);
                ctx.stroke();
                ctx.globalAlpha = 0.5 * reveal;
                ctx.fillStyle = 'rgba(255,255,255,.85)';
                ctx.beginPath();
                ctx.arc(x - 1, y - 1, 0.8, 0, Math.PI * 2);
                ctx.fill();
            }
            for (let i = 0; i < Math.ceil(simulation.deepWaterFishPopulation); i += 1) {
                const reveal = clamp(simulation.deepWaterFishPopulation - i, 0, 1);
                const ease = reveal * reveal * (3 - 2 * reveal);
                const y = sceneBottom - (sceneBottom - sceneHeight * (0.3 + i % 3 * 0.18)) * ease
                    + Math.sin(time * 0.7 + i) * 4;
                const x = sceneLeft + sceneWidth * (0.14 + ((i * 37) % 72) / 100)
                    + Math.sin(time * 0.32 + i) * 18;
                drawFish(
                    x,
                    y,
                    10 + i % 3 * 2,
                    Math.cos(time * 0.32 + i) >= 0 ? 1 : -1,
                    0.48 * ease,
                    time * 2.8 + i,
                    '#287d9b',
                    '#d9f4f7',
                    [-0.24, 0.12, -0.02, 0.22][i % 4]
                );
            }
        } else if (fluidName === 'seawater') {
            for (let i = 0; i < Math.ceil(simulation.deepWaterFishPopulation); i += 1) {
                const reveal = clamp(simulation.deepWaterFishPopulation - i, 0, 1);
                const y = sceneBottom - ((sceneBottom - sceneHeight * (0.25 + i % 4 * 0.17))
                    * (reveal * reveal * (3 - 2 * reveal)))
                    + Math.sin(time * 0.35 + i) * 5;
                const direction = Math.sin(time * 0.28 + i) >= 0 ? 1 : -1;
                const x = sceneLeft + sceneWidth * (0.18 + ((i * 29) % 64) / 100)
                    + Math.sin(time * 0.22 + i * 1.3) * 24;
                drawFish(
                    x,
                    y,
                    10 + i % 3 * 2,
                    direction,
                    0.72 * reveal,
                    time * 3.1 + i,
                    i % 2 ? '#79b6c0' : '#58a0ab',
                    '#d9f1f3',
                    [-0.18, 0.16, -0.04, 0.24][i % 4]
                );
            }
        } else if (fluidName === 'oil') {
            for (let i = 0; i < Math.ceil(simulation.deepWaterBubblePopulation); i += 1) {
                const reveal = clamp(simulation.deepWaterBubblePopulation - i, 0, 1);
                const x = sceneLeft + sceneWidth * (0.08 + ((i * 43) % 84) / 100);
                const y = sceneBottom - ((time * (1.4 + i % 3) + i * 71) % (sceneHeight + 30));
                ctx.globalAlpha = 0.62 * reveal;
                ctx.fillStyle = '#e8c36a';
                ctx.beginPath();
                ctx.ellipse(x, y, 5 + i % 2, 7 + i % 3, 0.2, 0, Math.PI * 2);
                ctx.fill();
            }
        } else if (fluidName === 'honey') {
            ctx.globalAlpha = 0.72;
            ctx.fillStyle = '#d8a64f';
            for (let i = 0; i < Math.ceil(simulation.deepWaterBubblePopulation); i += 1) {
                const reveal = clamp(simulation.deepWaterBubblePopulation - i, 0, 1);
                const x = sceneLeft + sceneWidth * (0.12 + ((i * 53) % 76) / 100);
                const y = sceneBottom - ((time * 0.8 + i * 67) % (sceneHeight + 20));
                ctx.beginPath();
                ctx.arc(x, y, 4 + i % 4, 0, Math.PI * 2);
                ctx.fill();
                ctx.globalAlpha = 0.28 * reveal;
            }
        } else if (fluidName === 'mercury') {
            ctx.strokeStyle = 'rgba(225,235,236,.82)';
            ctx.lineWidth = 2;
            for (let i = 0; i < Math.ceil(simulation.deepWaterParticlePopulation); i += 1) {
                const reveal = clamp(simulation.deepWaterParticlePopulation - i, 0, 1);
                const x = sceneLeft + sceneWidth * (0.08 + ((i * 37) % 84) / 100);
                const y = sceneTop + ((time * 5 + i * 41) % (sceneHeight + 12));
                ctx.globalAlpha = 0.58 * reveal;
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(x + 5, y - 1);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(x - 7, y + 4, 2.2, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.globalAlpha = 0.18;
            ctx.fillStyle = '#ecf2f3';
            for (let i = 0; i < 5; i += 1) {
                const x = sceneLeft + sceneWidth * (0.12 + i * 0.2);
                const y = sceneTop + sceneHeight * (0.18 + i % 3 * 0.24);
                ctx.beginPath();
                ctx.ellipse(x, y, 10, 2, 0, 0, Math.PI * 2);
                ctx.fill();
            }
        }

        ctx.restore();
    }

    // Draw the tank simulation.
    function draw() {
        const z = getTankGeometry();
        const { w, h, top, bottom, left, right, obj } = z;
        ctx.clearRect(0, 0, w, h);
        ctx.save();
        ctx.translate(0, -simulation.cameraY);

        const tankVisible = !tankRemoved();
        if (tankVisible) {
            ctx.lineWidth = 5;
            ctx.strokeStyle = '#7da7bd';
            ctx.beginPath();
            ctx.moveTo(left, top);
            ctx.lineTo(left, bottom);
            ctx.lineTo(right, bottom);
            ctx.lineTo(right, top);
            ctx.stroke();
        }

        const c = getForcesAt(simulation.y, z);
        const surface = c.surface;
        const waterTop = tankVisible ? surface : Math.max(surface, simulation.cameraY);
        const waterBottom = tankVisible ? bottom - 3 : simulation.cameraY + h;
        const water = ctx.createLinearGradient(0, waterTop, 0, waterBottom);
        const visual = fluidVisual();
        water.addColorStop(0, visual.top);
        water.addColorStop(1, visual.bottom);
        ctx.fillStyle = water;
        const waterLeft = tankVisible ? left + 3 : 0;
        const waterRight = tankVisible ? right - 3 : w;
        ctx.fillRect(waterLeft, waterTop, waterRight - waterLeft, waterBottom - waterTop);
        drawDeepWaterDecorations(z, surface);
        ctx.strokeStyle = visual.surface;
        ctx.lineWidth = 2;
        ctx.beginPath();
        const splashAge = simulation.splash
            ? (performance.now() - simulation.splash.startedAt) / 1000
            : 1;
        const time = performance.now() / 1000;
        const surfaceBehavior = simulation.splash?.behavior || fluidVisual();
        const splashScale = simulation.splash?.scale || 1;
        const splashDurationUsed = (simulation.splash?.duration || surfaceBehavior.splashDuration) / 1000;
        const waveStrength = 3.2 * splashScale * surfaceBehavior.splashAmplitude
            * (1 - clamp(splashAge / splashDurationUsed, 0, 1));
        for (let x = waterLeft; x <= waterRight; x += 4) {
            const distance = simulation.splash ? Math.abs(x - simulation.splash.x) : 0;
            const idleWave = $('idleWavesToggle').checked
                ? Math.sin((x - left) * 0.035 + time * surfaceBehavior.idleSpeed) * surfaceBehavior.idleAmplitude
                    + Math.sin((x - left) * 0.07 - time * surfaceBehavior.idleSpeed * 0.7)
                        * surfaceBehavior.idleAmplitude * 0.38
                : 0;
            const splashWave = simulation.splash
                ? Math.sin(distance * 0.075 / splashScale - splashAge * surfaceBehavior.splashSpeed)
                    * waveStrength * Math.exp(-distance / (260 * splashScale))
                : 0;
            const wave = idleWave + splashWave;
            if (x === waterLeft) ctx.moveTo(x, surface + wave);
            else ctx.lineTo(x, surface + wave);
        }
        ctx.stroke();

        if (tankVisible) {
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = 'rgba(20,116,167,.45)';
            ctx.beginPath();
            ctx.moveTo(right + 9, z.baseSurface);
            ctx.lineTo(right + 9, surface);
            ctx.stroke();
            ctx.setLineDash([]);
        }

        ctx.strokeStyle = 'rgba(255,255,255,.75)';
        ctx.lineWidth = 1.5;
        for (let i = 0; i < 5; i += 1) {
            const x = left + 30 + i * (right - left - 80) / 4;
            ctx.beginPath();
            ctx.moveTo(x, surface + 7);
            ctx.quadraticCurveTo(x + 9, surface + 2, x + 18, surface + 7);
            ctx.stroke();
        }

        const x = w / 2 - obj / 2;
        const y = simulation.y;
        const objectGradient = ctx.createLinearGradient(x, y, x + obj, y + obj);
        objectGradient.addColorStop(0, '#f1d29b');
        objectGradient.addColorStop(1, '#b98243');
        ctx.fillStyle = objectGradient;
        ctx.strokeStyle = '#805a32';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(x, y, obj, obj, 5);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#523a22';
        ctx.font = 'bold 10px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText('OBJECT', x + obj / 2, y + obj / 2 + 4);

        drawSplash(z);

        if ($('forcesToggle').checked) {
            const forceScale = clamp(68 / Math.max(c.buoyancy, c.weight, 1), 0.012, 0.7);
            if (c.buoyancy > 0) {
                arrow(x + obj + 19, y + obj * 0.72, Math.max(12, c.buoyancy * forceScale), true, '#16845b', 'Fᵦ');
            }
            arrow(x - 20, y + obj * 0.28, Math.max(12, c.weight * forceScale), false, '#bd554d', 'Fg');
        }

        if ($('labelsToggle').checked && tankVisible) {
            ctx.fillStyle = '#35566b';
            ctx.font = '11px system-ui';
            ctx.textAlign = 'left';
            ctx.fillText('FLUID SURFACE', left + 8, surface - 10);
            ctx.fillText('Initial waterline', right + 14, z.baseSurface + 4);
            ctx.fillText('TANK', left, top - 15);
            ctx.textAlign = 'right';
            ctx.fillText(fmt(rhoF(), 0) + ' kg/m³', right - 8, surface + 21);
        }
        ctx.restore();
    }

    // Draw brief ripples and droplets when the object enters the water.
    function drawSplash() {
        if (!simulation.splash) return;

        const behavior = simulation.splash.behavior || fluidVisual();
        const progress = (performance.now() - simulation.splash.startedAt) / simulation.splash.duration;
        if (progress >= 1) {
            simulation.splash = null;
            return;
        }

        const { x, y, scale: splashScale } = simulation.splash;
        const fade = 1 - progress;
        ctx.save();
        ctx.strokeStyle = `rgba(255,255,255,${fade * 0.9})`;
        ctx.lineWidth = 2;

        for (let ring = 0; ring < behavior.rings; ring += 1) {
            const ringProgress = clamp(progress * 1.4 - ring * 0.35, 0, 1);
            if (ringProgress > 0) {
                ctx.beginPath();
                ctx.ellipse(
                    x,
                    y,
                    (8 + ringProgress * 38) * splashScale,
                    (2 + ringProgress * 7) * splashScale,
                    0,
                    0,
                    Math.PI * 2
                );
                ctx.stroke();
            }
        }

        ctx.fillStyle = `rgba(255,255,255,${fade * 0.9})`;
        for (let drop = 0; drop < behavior.drops; drop += 1) {
            const direction = drop - 2;
            const dropX = x + direction * progress * 12 * splashScale * behavior.splashAmplitude;
            const dropY = y - Math.sin(progress * Math.PI) * (12 + (drop % 3) * 5)
                    * splashScale * behavior.splashAmplitude
                + progress * progress * 12 * splashScale * behavior.splashAmplitude;
            ctx.beginPath();
            ctx.arc(dropX, dropY, 1.5 * splashScale, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.restore();
    }

    // ==================================================
    // GRAPH VISUALIZATION
    // ==================================================
    function drawGraph() {
        const { w, h } = sizeCanvas(graph, gx);
        const pad = { l: 42, r: 12, t: 14, b: 28 };
        gx.clearRect(0, 0, w, h);
        gx.font = '10px system-ui';
        gx.fillStyle = '#637b8c';
        gx.strokeStyle = '#e4ebf0';
        gx.lineWidth = 1;

        for (let i = 0; i <= 4; i += 1) {
            const y = pad.t + (h - pad.t - pad.b) * i / 4;
            gx.beginPath();
            gx.moveTo(pad.l, y);
            gx.lineTo(w - pad.r, y);
            gx.stroke();
        }

        let max = 1;
        simulation.samples.forEach(point => {
            max = Math.max(max, point.b, point.w);
        });
        max *= 1.12;
        gx.fillStyle = '#637b8c';
        gx.textAlign = 'right';
        for (let i = 0; i <= 4; i += 1) {
            const value = max * (1 - i / 4);
            const y = pad.t + (h - pad.t - pad.b) * i / 4;
            gx.fillText(fmt(value, 0), pad.l - 6, y + 3);
        }

        const line = (key, color) => {
            if (simulation.samples.length < 2) return;
            gx.strokeStyle = color;
            gx.lineWidth = 2.3;
            gx.beginPath();
            simulation.samples.forEach((point, i) => {
                const x = pad.l + (w - pad.l - pad.r) * i / (simulation.samples.length - 1);
                const y = pad.t + (h - pad.t - pad.b) * (1 - point[key] / max);
                if (i) gx.lineTo(x, y);
                else gx.moveTo(x, y);
            });
            gx.stroke();
        };

        line('b', '#16845b');
        line('w', '#bd554d');
        gx.textAlign = 'left';
        gx.fillStyle = '#16845b';
        gx.fillText('— Buoyancy', pad.l, h - 7);
        gx.fillStyle = '#bd554d';
        gx.fillText('— Weight', pad.l + 90, h - 7);
    }

    // ==================================================
    // LIVE RESULTS AND OUTPUTS
    // ==================================================
    function updateResults() {
        const z = getTankGeometry();
        const c = getForcesAt(simulation.y, z);
        const density = rhoO();
        const fluid = rhoF();
        const depth = (simulation.y + z.obj / 2 - c.surface) / z.scale;
        const velocity = simulation.v / z.scale;
        const equilibriumFraction = density <= fluid ? clamp(density / fluid, 0, 1) : 1;
        const nearBuoyantEquilibrium = density <= fluid
            && Math.abs(c.fraction - equilibriumFraction) < 0.005
            && Math.abs(velocity) < 0.01;
        const roundReadouts = $('roundReadoutsToggle')?.checked || false;
        const displayNumber = (value, precision) => fmt(value, roundReadouts ? 2 : precision);
        const floating = density < fluid;
        const sinking = density > fluid;
        const label = floating ? 'FLOATING' : sinking ? 'SINKING' : 'NEUTRALLY BUOYANT';

        $('status').textContent = label;
        $('status').className = 'pill' + (sinking ? ' sink' : (!floating ? ' neutral' : ''));
        $('density').textContent = displayNumber(density, 1);
        $('buoyancy').textContent = displayNumber(c.buoyancy, 2);
        $('weight').textContent = displayNumber(c.weight, 2);
        $('submerged').textContent = displayNumber(c.fraction * 100, 1) + '%';
        $('equilibriumFraction').textContent = density === fluid
            ? '100%'
            : displayNumber(equilibriumFraction * 100, 1) + '%';
        $('equilibriumFractionNote').textContent = density < fluid
            ? 'floats at this fraction'
            : density > fluid
                ? 'fully submerged—sinks'
                : 'fully submerged—neutral';
        $('depthText').textContent = depth >= 0
            ? 'Object center: ' + displayNumber(depth, 9) + ' m below surface'
            : 'Object center: ' + displayNumber(-depth, 9) + ' m above surface';

        $('bVal').textContent = displayNumber(c.buoyancy, 2) + ' N';
        $('wVal').textContent = displayNumber(c.weight, 2) + ' N';
        const max = Math.max(c.buoyancy, c.weight, 1);
        $('bBar').style.width = clamp(c.buoyancy / max * 100, 0, 100) + '%';
        $('wBar').style.width = clamp(c.weight / max * 100, 0, 100) + '%';

        const net = c.buoyancy - c.weight;
        $('net').textContent = 'Net force (without drag) = ' + displayNumber(net, 2) + ' N';
        $('interpret').textContent = floating
            ? 'The object is less dense than the fluid. It floats partially submerged; at equilibrium, buoyancy equals its weight.'
            : sinking
                ? 'The object is denser than the fluid. It sinks while fully submerged because its weight exceeds the maximum buoyant force.'
                : 'Object and fluid densities match. Fully submerged, buoyancy equals weight, so the object can remain suspended.';
        $('formulaDetail').textContent = floating
            ? 'For ideal floating equilibrium, submerged fraction = object density ÷ fluid density = ' + displayNumber(density / fluid * 100, 1) + '%.'
            : sinking
                ? 'When fully submerged, displaced volume equals the object volume. Maximum buoyancy is the weight of that displaced fluid.'
                : 'At neutral buoyancy, the object is fully submerged and its weight equals the weight of displaced fluid.';

        if (!tankRemoved() && simulation.y === z.bottom - z.obj && simulation.v === 0) {
            $('motionText').textContent = 'Object is resting on the tank bottom.';
        } else if (nearBuoyantEquilibrium) {
            $('motionText').textContent = 'Object has settled near buoyant equilibrium.';
        } else if (simulation.v === 0) {
            $('motionText').textContent = 'Object is at rest.';
        } else {
            $('motionText').textContent = simulation.v > 0
                ? 'Object moving downward.'
                : 'Object moving upward.';
        }

        const velocityDisplay = roundReadouts
            ? velocity === 0
                ? '0.00'
                : Math.abs(velocity) < 0.005
                    ? (velocity < 0 ? '−<0.01' : '<0.01')
                    : fmt(velocity, 2)
            : velocity === 0
                ? '0'
                : Math.abs(velocity) < 1e-6
                    ? velocity.toExponential(3)
                    : fmt(velocity, 6);
        if ($('velocityText')) {
            $('velocityText').textContent = 'Vertical velocity (+ down): ' + velocityDisplay + ' m/s';
        }
        if ($('timeText')) {
            $('timeText').textContent = 'Elapsed: ' + fmt(simulation.t, 2) + ' s';
        }
    }

    // Format the control value labels.
    function updateValueLabels() {
        $('massOut').textContent = fmt(mass(), 2) + ' kg';
        $('volOut').textContent = volume().toFixed(4) + ' m³';
        $('gravityOut').textContent = gravity().toFixed(2) + ' m/s²';
        $('speedOut').textContent = fmt(modelValues.speed, 2) + '×';
    }

    function changeInputs(syncControls = true) {
        if (syncControls) {
            pairedControls.forEach(({ slider, number, key }) => {
                $(number).value = $(slider).value;
            });
        }
        updateFluidColor();
        updateValueLabels();
        startPosition();
    }

    function setTankMode() {
        pairedControls.forEach(({ slider, number, openMax, key }) => {
            const range = $(slider);
            const numeric = $(number);
            const originalMax = range.dataset.originalMax;
            if (tankRemoved()) {
                numeric.removeAttribute('max');
                range.max = String(openMax);
                range.value = String(Math.min(modelValues[key], openMax));
            } else {
                range.max = originalMax;
                numeric.max = originalMax;
                numeric.value = String(clamp(modelValues[key], Number(range.min), Number(originalMax)));
                range.value = numeric.value;
            }
        });
        changeInputs(false);
    }

    // ==================================================
    // ANIMATION LOOP
    // ==================================================
    function frame(ts) {
        if (!simulation.last) simulation.last = ts;
        const real = (ts - simulation.last) / 1000;
        simulation.last = ts;

        if (simulation.playing) {
            const dt = real * modelValues.speed;
            const z = getTankGeometry();
            if (dt > 0) integrate(dt, z);
            updateResults();
        }

        const z = getTankGeometry();
        if (tankRemoved()) {
            const target = Math.max(0, simulation.y + z.obj / 2 - z.h * 0.55);
            simulation.cameraY = target;
        } else {
            simulation.cameraY = 0;
        }
        draw();
        drawGraph();
        requestAnimationFrame(frame);
    }

    // ==================================================
    // EXPERIMENT HISTORY
    // ==================================================
    function saveResult() {
        const inputValues = readNumericInputs();
        if (!inputValues.values) {
            pauseForInvalidInput(inputValues.invalidLabel);
            return;
        }

        const density = rhoO();
        const fluid = rhoF();
        const classification = density < fluid ? 'Floats' : density > fluid ? 'Sinks' : 'Neutral';

        simulation.history.unshift({
            name: $('objname').value.trim() || 'Object',
            density,
            fluid: $('fluid').selectedOptions[0].textContent,
            classification
        });
        simulation.history = simulation.history.slice(0, 12);
        renderHistory();
    }

    // Display saved experiments.
    function renderHistory() {
        if (!simulation.history.length) {
            $('history').innerHTML = '<div class="empty">No saved experiments yet.</div>';
            return;
        }

        const table = document.createElement('table');
        table.className = 'history';
        const thead = document.createElement('thead');
        thead.innerHTML = '<tr><th>Object</th><th>Density</th><th>Fluid</th><th>Result</th></tr>';
        table.append(thead);

        const body = document.createElement('tbody');
        simulation.history.forEach(result => {
            const tr = document.createElement('tr');
            [result.name, fmt(result.density, 0) + ' kg/m³', result.fluid, result.classification].forEach(text => {
                const td = document.createElement('td');
                td.textContent = text;
                tr.append(td);
            });
            body.append(tr);
        });
        table.append(body);
        $('history').replaceChildren(table);
    }

    // Restore default experiment values.
    function resetValues() {
        $('preset').value = 'custom';
        $('objname').value = 'Custom object';
        $('mass').value = '2';
        $('volume').value = '.004';
        $('fluid').value = '1000';
        $('gravity').value = '9.81';
        $('speed').value = '1';
        if ($('initialVelocity')) $('initialVelocity').value = '0';
        changeInputs();
    }

    // ==================================================
    // CONTROL EVENT WIRING
    // ==================================================
    pairedControls.forEach(({ slider, number, key }) => {
        $(slider).dataset.originalMax = $(slider).max;
        $(slider).addEventListener('input', () => {
            $(number).value = $(slider).value;
            changeInputs();
        });

        $(number).addEventListener('input', () => {
            const numericInput = $(number);
            if (numericInput.value && numericInput.validity.valid
                && Number.isFinite(numericInput.valueAsNumber)) {
                $(slider).value = String(Math.min(numericInput.valueAsNumber, Number($(slider).max)));
            }
            startPosition();
        });

        $(number).addEventListener('blur', () => {
            const numericInput = $(number);
            if (!numericInput.value || !numericInput.validity.valid
                || !Number.isFinite(numericInput.valueAsNumber)) {
                numericInput.value = String(modelValues[key]);
                startPosition();
            }
        });
    });

    // Update the model when these inputs change.
    ['fluid', 'objname'].forEach(id => {
        $(id).addEventListener('input', () => changeInputs(false));
    });

    // Apply the selected preset values.
    $('preset').addEventListener('change', event => {
        const preset = presets[event.target.value];
        if (preset) {
            $('objname').value = preset.name;
            $('mass').value = preset.mass;
            $('volume').value = preset.volume;
            changeInputs();
        }
    });

    // Connect page controls to their actions.
    $('play').addEventListener('click', () => {
        if (!simulation.playing) {
            const inputValues = readNumericInputs();
            if (!inputValues.values) {
                pauseForInvalidInput(inputValues.invalidLabel);
                return;
            }
            Object.assign(modelValues, inputValues.values);
        }
        simulation.playing = !simulation.playing;
        updatePlayButton();
        if (simulation.playing) simulation.last = 0;
    });

    $('restart').addEventListener('click', startPosition);
    $('reset').addEventListener('click', resetValues);
    $('dropToggle').addEventListener('change', startPosition);
    $('removeTankToggle').addEventListener('change', setTankMode);
    if ($('initialVelocity')) {
        $('initialVelocity').addEventListener('input', startPosition);
        $('initialVelocity').addEventListener('blur', () => {
            const input = $('initialVelocity');
            if (!input.value || !input.validity.valid || !Number.isFinite(input.valueAsNumber)) {
                input.value = String(modelValues.initialVelocity);
                startPosition();
            }
        });
    }
    $('objname').addEventListener('blur', () => {
        if (!$('objname').value.trim()) $('objname').value = 'Custom object';
    });
    $('save').addEventListener('click', saveResult);
    $('clearHistory').addEventListener('click', () => {
        simulation.history = [];
        renderHistory();
    });
    ['forcesToggle', 'labelsToggle', 'idleWavesToggle'].forEach(id => {
        $(id).addEventListener('change', draw);
    });
    if ($('roundReadoutsToggle')) {
        $('roundReadoutsToggle').addEventListener('change', updateResults);
    }
    const physicsDialog = $('physicsDialog');
    $('physicsHelpButton').addEventListener('click', () => physicsDialog.showModal());
    $('closePhysicsDialog').addEventListener('click', () => physicsDialog.close());
    physicsDialog.addEventListener('click', event => {
        if (event.target === physicsDialog) physicsDialog.close();
    });
    physicsDialog.addEventListener('keydown', event => {
        if (event.key === 'Escape') physicsDialog.close();
    });
    window.addEventListener('resize', () => {
        draw();
        drawGraph();
    });

    // ==================================================
    // INITIALIZATION
    // ==================================================
    updateFluidColor();
    updateValueLabels();
    startPosition();
    requestAnimationFrame(frame);
})();
