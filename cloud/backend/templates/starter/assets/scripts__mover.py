"""Moving Platform hook script.
The platform's 0ms client-predicted motion & player carrying are driven by its
Path Mover component (edit Offset/Speed/Mode in the Inspector, or tune it live
here with entity.get_mover())."""


class Mover:
    def OnUpdate(self, entity, dt, input):
        # Example: toggle or change speed dynamically with mv = entity.get_mover()
        pass
