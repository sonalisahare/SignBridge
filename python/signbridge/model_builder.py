import json
from pathlib import Path

import numpy as np


def build_model():
    import tensorflow as tf
    inputs=tf.keras.Input(shape=(42,),name='landmarks')
    x=tf.keras.layers.BatchNormalization(epsilon=.001,name='normalization')(inputs)
    for index,units in enumerate((128,64,32)):
        x=tf.keras.layers.Dense(units,name=f'dense_{index+1}')(x)
        x=tf.keras.layers.Lambda(lambda value:value*tf.math.tanh(tf.math.softplus(value)),name=f'mish_{index+1}')(x)
        x=tf.keras.layers.Dropout(.2,name=f'dropout_{index+1}')(x)
    outputs=tf.keras.layers.Dense(26,activation='softmax',name='letters')(x)
    return tf.keras.Model(inputs,outputs,name='signbridge_asl_alphabet')


def from_baseline(weights_path):
    model=build_model(); data=json.loads(Path(weights_path).read_text(encoding='utf-8'))
    batch=data['batch']; model.get_layer('normalization').set_weights([np.array(batch['gamma'],dtype=np.float32),np.array(batch['beta'],dtype=np.float32),np.array(batch['mean'],dtype=np.float32),np.array(batch['variance'],dtype=np.float32)])
    for index,layer in enumerate(data['layers'],1):
        model.get_layer(f'dense_{index}' if index<4 else 'letters').set_weights([np.array(layer['kernel'],dtype=np.float32),np.array(layer['bias'],dtype=np.float32)])
    return model


def export_tflite(model,path):
    import tensorflow as tf
    converter=tf.lite.TFLiteConverter.from_keras_model(model)
    converter.target_spec.supported_ops=[tf.lite.OpsSet.TFLITE_BUILTINS]
    converter.optimizations=[]
    data=converter.convert(); Path(path).write_bytes(data); return Path(path)
