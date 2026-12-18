"""Native CustomTkinter diagnostics; the main interface remains unchanged."""
import importlib.util
import os
import platform
import sys


def diagnostics(db_path='', model_path=''):
    import customtkinter as ctk
    ctk.set_appearance_mode('dark')
    ctk.set_default_color_theme('blue')
    root=ctk.CTk(); root.title('Signbridge — Python engine'); root.geometry('520x420'); root.resizable(False,False)
    frame=ctk.CTkFrame(root,corner_radius=16); frame.pack(fill='both',expand=True,padx=18,pady=18)
    ctk.CTkLabel(frame,text='Signbridge Python engine',font=ctk.CTkFont(size=23,weight='bold')).pack(pady=(22,5))
    ctk.CTkLabel(frame,text='Local recognition, quizzes and speech.',text_color='#a7adc2').pack(pady=(0,18))
    lines=[f'Python {platform.python_version()} · {platform.machine()}',f'Database: {db_path or "not configured"}',f'Models: {model_path or "not configured"}']
    for name,label in [('cv2','OpenCV'),('mediapipe','MediaPipe'),('numpy','NumPy'),('ai_edge_litert','TensorFlow Lite / LiteRT'),('pyttsx3','pyttsx3'),('customtkinter','CustomTkinter'),('PIL','Pillow')]:
        lines.append(f'{label}: {"available" if importlib.util.find_spec(name) else "not installed"}')
    for line in lines:
        ctk.CTkLabel(frame,text=line,anchor='w',justify='left',wraplength=450,text_color='#d3d8e8').pack(fill='x',padx=22,pady=3)
    ctk.CTkButton(frame,text='Close',command=root.destroy,fg_color='#8b5cf6',hover_color='#7c3aed').pack(pady=22)
    root.mainloop()


if __name__=='__main__': diagnostics(os.environ.get('SIGNBRIDGE_DB',''),os.environ.get('SIGNBRIDGE_MODELS',''))
