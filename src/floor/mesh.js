import { Euler, Matrix3, Matrix4, Vector3 } from "three";

/** Where an item [model, x, y, z, pick, stretch, turn] stands; turn = [around y, x, z]. */
const euler = new Euler();
const stretched = new Vector3();
export function placement(matrix, [, x, y, z, , stretch = 1, turn]) {
  if (turn) {
    matrix.makeRotationFromEuler(euler.set(turn[1], turn[0], turn[2], "YXZ"));
  } else {
    matrix.identity();
  }
  return matrix.scale(stretched.set(1, stretch, 1)).setPosition(x, y, z);
}

export function createMeshBuilder() {
  let tag = 0;
  const tags = [];
  const positions = [];
  const colors = [];
  const paints = [];
  const normals = [];
  let transform = new Matrix4();
  const point = new Vector3();
  const normal = new Vector3();
  return {
    tag(value) {
      tag = value;
    },
    add(geometry, color, x, y, z, turnX = 0, turnY = 0, turnZ = 0) {
      const matrix = new Matrix4()
        .makeRotationFromEuler(new Euler(turnX, turnY, turnZ))
        .setPosition(x, y, z)
        .premultiply(transform);
      const normalMatrix = new Matrix3().getNormalMatrix(matrix);
      const vertices = geometry.attributes.position;
      const vertexNormals = geometry.attributes.normal;
      const rgb = typeof color == "string" ? parseInt(color.slice(1), 16) : color;
      const red = rgb >> 16;
      const green = (rgb >> 8) & 255;
      const blue = rgb & 255;
      const count = geometry.index ? geometry.index.count : vertices.count;
      for (let k = 0; k < count; k += 3) {
        tags.push(tag);
      }
      for (let k = 0; k < count; k++) {
        const at = geometry.index ? geometry.index.array[k] : k;
        point.fromBufferAttribute(vertices, at).applyMatrix4(matrix);
        normal.fromBufferAttribute(vertexNormals, at).applyMatrix3(normalMatrix).normalize();
        positions.push(point.x, point.y, point.z);
        normals.push(normal.x, normal.y, normal.z);
        paints.push(red, green, blue);
        const light = Math.max(0, -normal.x * 0.47 + normal.y * 0.82 + normal.z * 0.33);
        const shade = 0.845 + 0.135 * normal.y + 0.108 * light - 0.055 * normal.x;
        colors.push(
          red * shade + light * 9 - 5,
          green * (shade * 0.87 + 0.13) + light * 7 - 4,
          blue * (shade * 0.72 + 0.28) + light * 3 - 2,
        );
      }
    },
    group(x, y, z, turnY, draw, turnZ = 0) {
      const outer = transform;
      transform = transform
        .clone()
        .multiply(new Matrix4().makeRotationFromEuler(new Euler(0, turnY, turnZ)).setPosition(x, y, z));
      draw();
      transform = outer;
    },
    finish() {
      return {
        tags: new Uint16Array(tags),
        p: new Float32Array(positions),
        c: new Float32Array(colors), // shaded for the way the model faces
        paint: new Float32Array(paints), // not shaded
        n: new Float32Array(normals),
        v: new Float32Array(positions.length),
      };
    },
  };
}
