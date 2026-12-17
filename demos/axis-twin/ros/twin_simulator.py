"""Position-only six-joint simulation. This is not a physical robot controller."""
import bisect
import json
import math
import time

import rclpy
from rclpy.node import Node
from sensor_msgs.msg import JointState
from std_msgs.msg import Bool, String
from trajectory_msgs.msg import JointTrajectory

NAMES = [f'joint_{i}' for i in range(1, 7)]
LOWER = [math.radians(v) for v in [-180, -135, -150, -180, -120, -360]]
UPPER = [math.radians(v) for v in [180, 135, 150, 180, 120, 360]]
HOME = [math.radians(v) for v in [0, -35, 65, 0, 25, 0]]


class TwinSimulator(Node):
    def __init__(self):
        super().__init__('axis_twin_simulator')
        self.position = list(HOME)
        self.velocity = [0.0] * 6
        self.frames = []
        self.started = 0.0
        self.mode = 'idle'
        self.progress = 0.0
        self.detail = 'Simulator ready'
        self.last_tick = time.monotonic()
        self.states = self.create_publisher(JointState, '/twin/joint_states', 10)
        self.status = self.create_publisher(String, '/twin/status', 10)
        self.create_subscription(JointTrajectory, '/twin/command', self.command, 10)
        self.create_subscription(Bool, '/twin/stop', self.stop, 10)
        self.create_timer(1 / 30, self.tick)
        self.create_timer(0.2, self.publish_status)
        self.get_logger().info('AX-6 simulator at 30 Hz; command=/twin/command')

    def command(self, message):
        try:
            names = list(message.joint_names)
            if len(names) != 6 or len(set(names)) != 6 or set(names) != set(NAMES):
                raise ValueError('joint_names must contain joint_1..joint_6 exactly once')
            if not 2 <= len(message.points) <= 10000:
                raise ValueError('trajectory requires 2..10000 points')
            order = [names.index(name) for name in NAMES]
            frames = []
            for point in message.points:
                stamp = point.time_from_start
                t = stamp.sec + stamp.nanosec / 1e9
                if stamp.sec < 0 or not 0 <= stamp.nanosec < 1e9 or not 0 <= t <= 480:
                    raise ValueError('invalid trajectory time')
                if len(point.positions) != 6:
                    raise ValueError('each frame requires six positions')
                positions = [point.positions[index] for index in order]
                if any(not math.isfinite(v) or v < LOWER[i] - 1e-8 or v > UPPER[i] + 1e-8 for i, v in enumerate(positions)):
                    raise ValueError('nonfinite position or joint limit exceeded')
                if frames and t <= frames[-1][0]:
                    raise ValueError('timestamps must strictly increase')
                frames.append((t, positions))
            if frames[0][0] != 0:
                raise ValueError('first timestamp must be zero')
            # Blend from the current measured pose to the first commanded pose.
            # A 0.5s lead-in avoids teleporting to a mismatched first keyframe.
            if max(abs(a - b) for a, b in zip(self.position, frames[0][1])) > 1e-3:
                frames = [(0.0, list(self.position))] + [(t + 0.5, p) for t, p in frames]
            self.frames = frames
            self.started = time.monotonic()
            self.mode = 'executing'
            self.progress = 0.0
            self.detail = f'Accepted {len(message.points)} points'
            self.get_logger().info(self.detail)
        except (ValueError, IndexError) as exc:
            self.detail = 'Rejected: ' + str(exc)
            self.get_logger().warning(self.detail)
            self.publish_status()

    def stop(self, message):
        if message.data:
            self.frames = []
            self.mode = 'stopped'
            self.velocity = [0.0] * 6
            self.detail = 'Stopped at current pose'
            self.publish_status()

    def tick(self):
        now = time.monotonic()
        previous = list(self.position)
        if self.frames:
            elapsed = now - self.started
            duration = self.frames[-1][0]
            if elapsed >= duration:
                self.position = list(self.frames[-1][1])
                self.progress = 1.0
                self.frames = []
                self.mode = 'idle'
                self.detail = 'Trajectory complete'
            else:
                index = min(bisect.bisect_right([p[0] for p in self.frames], elapsed) - 1, len(self.frames) - 2)
                t0, a = self.frames[index]
                t1, b = self.frames[index + 1]
                u = max(0.0, min(1.0, (elapsed - t0) / (t1 - t0)))
                u = u * u * (3 - 2 * u)
                self.position = [x + (y - x) * u for x, y in zip(a, b)]
                self.progress = elapsed / duration
        dt = max(now - self.last_tick, 1e-6)
        self.velocity = [(p - old) / dt for p, old in zip(self.position, previous)]
        self.last_tick = now
        state = JointState()
        state.header.stamp = self.get_clock().now().to_msg()
        state.name = NAMES
        state.position = self.position
        state.velocity = self.velocity
        self.states.publish(state)

    def publish_status(self):
        message = String()
        message.data = json.dumps(dict(mode=self.mode, progress=self.progress, message=self.detail))
        self.status.publish(message)


def main():
    rclpy.init()
    node = TwinSimulator()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        if rclpy.ok():
            rclpy.shutdown()


if __name__ == '__main__':
    main()
