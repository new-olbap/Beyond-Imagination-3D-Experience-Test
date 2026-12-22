import * as THREE from 'three';
import { Way } from '../creatures/way.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Where the joints of its spine lie when it holds still in a pose, from the tail to the snout. */
const spine = ({ rig }, { p, q, params }) => { const T = new Float32Array(rig.T.length), Q = new Float32Array(rig.Q.length); rig.pose({ ...params, amp: 0 }, T, Q); return rig.joints.map((j, i) => { const b = Math.min(i, rig.joints.length - 2); return V(...j).applyQuaternion(new THREE.Quaternion().fromArray(Q, b * 4)).add(V().fromArray(T, b * 3)).applyQuaternion(q).add(p); }).reverse(); };

/** The ways of the whale. journey: from its sleep through the broken sky and back into the sea. leap: out of the sea and into the moon. round: afterwards, the long way round between the water and the moon. */
export const ways = ({ whale: a, moon: m }) => ({
  journey: new Way([V(-59, 9.095, -230.015), V(0, 9.095, -230.015), V(60, 9.095, -230.015) /* smoothed, it passes exactly where the whale lies */, V(110, 8, -230), V(160, 2, -232), V(208, -7, -241), V(252, -4, -261), V(288, 16, -292), V(312, 46, -332), V(324, 82, -380), V(322, 118, -430), V(308, 152, -478), V(282, 182, -518), V(246, 207, -546), V(202, 225, -559), V(156, 234, -555), V(112, 234, -538), V(70, 228, -516), V(28, 216, -500), V(-14, 197, -490), V(-56, 170, -485), V(-96, 134, -483), V(-132, 88, -483), V(-162, 34, -484), V(-190, -22, -486), V(-222, -74, -490), V(-264, -104, -498), V(-316, -112, -510)], { soften: 10 }),
  leap: new Way([V(-300, -90, -752), V(-240, -86, -724), V(-186, -66, -694), V(-140, -30, -662), V(-104, 17, -641), V(-69, 63, -622), V(-34, 109, -603), ...spine(a, m.pose)], { soften: 3 }).roll(40, 470, V(0, 1, 0).applyQuaternion(m.pose.q)),
  round: new Way([V(150, 46, -300), V(96, 66, -170), V(-34, 48, -120), V(-144, 60, -230), V(-130, 84, -400), V(20, 96, -455), V(140, 70, -410)], { closed: true }),
});
/** Marks along the first two, in metres: where the chest is when it sleeps, when it passes before the moon, when the sea has closed over it, and when it waits in the deep. */
export const ASLEEP = 99.34, BEFORE = 960, UNDER = 1390, BELOW = 99;
