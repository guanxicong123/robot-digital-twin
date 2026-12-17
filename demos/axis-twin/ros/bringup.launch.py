from pathlib import Path

from launch import LaunchDescription
from launch.actions import ExecuteProcess
from launch_ros.actions import Node


def generate_launch_description():
    return LaunchDescription([
        Node(package='rosbridge_server', executable='rosbridge_websocket',
             name='axis_rosbridge', output='screen',
             parameters=[{'port': 9090, 'address': '0.0.0.0',
                          'max_message_size': 1000000, 'unregister_timeout': 2.0}]),
        ExecuteProcess(cmd=['python3', str(Path(__file__).with_name('twin_simulator.py'))], output='screen'),
    ])
